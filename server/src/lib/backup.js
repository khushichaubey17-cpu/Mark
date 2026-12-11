import zlib from 'node:zlib';
import { Readable, pipeline } from 'node:stream';
import { ZipWriter, readZip, csvLine, parseCsv } from './csvZip.js';

/**
 * Whole-database backup and restore, as one gzipped JSON file.
 *
 * The app runs its own Postgres inside the container, so the database is only
 * as safe as the volume under it - and a redeploy without a persistent volume
 * starts empty. This is the copy that lives somewhere else: downloaded from
 * Settings -> System (or scripts/backup.js), restored the same way.
 *
 * JSON rather than pg_dump on purpose: it can be produced from the HTTP API of
 * a server that predates this file (scripts/backup.js does exactly that), it
 * restores into a newer schema by column name, and it opens in any editor.
 */

export const BACKUP_FORMAT = 'dudeai-backup';
export const BACKUP_VERSION = 1;

/**
 * Everything worth keeping, parents before children - the order rows are
 * restored in. `jobs` is left out on purpose: it is work in flight, and a
 * restored queue would re-run audits and sweeps that already happened.
 */
export const BACKUP_TABLES = [
  'tenants', 'users', 'packages', 'service_catalog', 'scoring_configs', 'areas',
  'discovery_runs', 'leads', 'activities', 'lead_stage_history', 'ai_suggestions', 'proposals',
  'dnc', 'lead_suppressions', 'api_usage', 'maintenance_runs',
  'foreign_deals', 'foreign_deal_strategies', 'foreign_deal_audit_logs',
  'accounts', 'account_aliases', 'sources', 'evidence', 'signals', 'icps', 'audits',
  'contacts', 'providers', 'platform_policies', 'saved_searches', 'monitors', 'runs', 'usage_events', 'watch_jobs', 'outreach', 'suppression', 'outcomes',
  'run_events', 'run_accounts', 'platform_notifications', 'crawl_cache',
];

const PAGE = 500;

export class BackupError extends Error {}

/** The newest migration this database has run, or null when it cannot be read. */
export async function latestMigration(db) {
  try {
    const row = await db('knex_migrations').orderBy('id', 'desc').first('name');
    return row?.name || null;
  } catch {
    return null;
  }
}

/**
 * The backup as JSON text, one table page at a time, so a large database never
 * has to sit in memory at once.
 *
 * Read inside one REPEATABLE READ transaction: the worker keeps updating leads
 * while this runs, and a backup that read leads before an audit and activities
 * after it would not be a state the database was ever in.
 */
export async function* backupJson(knex, { source = {} } = {}) {
  const trx = await knex.transaction();
  try {
    await trx.raw('set transaction isolation level repeatable read read only');
    const schema = await latestMigration(trx);
    yield '{"format":' + JSON.stringify(BACKUP_FORMAT)
      + ',"version":' + BACKUP_VERSION
      + ',"createdAt":' + JSON.stringify(new Date().toISOString())
      + ',"schema":' + JSON.stringify(schema)
      + ',"source":' + JSON.stringify({ method: 'database', ...source })
      + ',"tables":{';

    const counts = {};
    for (let t = 0; t < BACKUP_TABLES.length; t++) {
      const table = BACKUP_TABLES[t];
      yield (t ? ',' : '') + JSON.stringify(table) + ':[';
      let last = null;
      let n = 0;
      for (;;) {
        let q = trx(table).orderBy('id').limit(PAGE);
        if (last !== null) q = q.where('id', '>', last);
        const rows = await q;
        if (!rows.length) break;
        let chunk = '';
        for (const row of rows) {
          chunk += (n ? ',' : '') + JSON.stringify(row);
          n++;
        }
        yield chunk;
        last = rows[rows.length - 1].id;
        if (rows.length < PAGE) break;
      }
      counts[table] = n;
      yield ']';
    }
    yield '},"counts":' + JSON.stringify(counts) + '}';
  } finally {
    await trx.rollback().catch(() => {});
  }
}

/**
 * The gzipped backup as a Node stream. A failure part-way destroys the stream,
 * so the download breaks visibly instead of ending as a short file that looks
 * whole.
 */
export function backupStream(knex, opts) {
  const gzip = zlib.createGzip();
  pipeline(Readable.from(backupJson(knex, opts)), gzip, (err) => {
    if (err) console.error('[backup] failed part-way: ' + err.message);
  });
  return gzip;
}

/** Read and check a backup file (gzipped or plain JSON). Throws BackupError with a reason a person can act on. */
export function parseBackup(buffer) {
  if (!buffer || !buffer.length) throw new BackupError('The file is empty.');
  let text;
  try {
    text = buffer[0] === 0x1f && buffer[1] === 0x8b ? zlib.gunzipSync(buffer).toString('utf8') : buffer.toString('utf8');
  } catch (e) {
    throw new BackupError('The file is not a readable backup (' + e.message + '). It may have been cut short while downloading.');
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new BackupError('The file is not a backup: ' + e.message);
  }
  if (data?.format !== BACKUP_FORMAT) throw new BackupError('The file is not a DudeAI backup.');
  if (data.version !== BACKUP_VERSION) {
    throw new BackupError('Backup format version ' + data.version + ' is not supported by this version of the app.');
  }
  if (!data.tables || typeof data.tables !== 'object') throw new BackupError('The backup has no tables.');
  for (const [table, rows] of Object.entries(data.tables)) {
    if (!BACKUP_TABLES.includes(table)) throw new BackupError('The backup has an unknown table: ' + table);
    if (!Array.isArray(rows)) throw new BackupError('The backup table ' + table + ' is not a list of rows.');
  }
  if (!data.tables.tenants?.length) throw new BackupError('The backup has no tenant, so there is nothing to restore into.');
  return data;
}

const TEXT_TYPES = new Set(['text', 'character varying', 'character']);

/**
 * One row as this database's columns want it: columns it no longer has (or
 * extras an API export carried) dropped, JSON columns serialised - node-postgres
 * would otherwise send a JS array as a Postgres array, not as JSON.
 *
 * `text` is for rows read from CSV, where every value is already the text
 * Postgres parses (JSON columns hold JSON text). An empty string in a column
 * that is not text - what a spreadsheet leaves when it re-saves a NULL - is
 * read as NULL rather than failing the restore.
 */
export function prepareRow(row, columns, { text = false } = {}) {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    const col = columns[key];
    if (!col) continue;
    if (text) {
      out[key] = value === '' && !TEXT_TYPES.has(col.type) ? null : value;
      continue;
    }
    out[key] = value !== null && value !== undefined && (col.type === 'jsonb' || col.type === 'json')
      ? JSON.stringify(value)
      : value;
  }
  return out;
}

/** Row counts per table, as a restore would see them. */
export function backupCounts(data) {
  return Object.fromEntries(BACKUP_TABLES.map((t) => [t, (data.tables[t] || []).length]));
}

/**
 * Replace everything in this database with a backup, in one transaction: it
 * either all lands or none of it does. Tables the backup does not carry end up
 * empty - a restore is a return to that moment, not a merge.
 *
 * `expected` is the row count per table the backup says it holds; any table
 * that reads back short (a file edited or cut short) aborts the whole restore.
 */
async function restoreInto(knex, { schema, rowsOf, text = false, expected = null, batch = 200 }) {
  const current = await latestMigration(knex);
  if (schema && current && schema > current) {
    throw new BackupError('This backup was made by a newer version of the app (' + schema + '). Deploy that version, then restore.');
  }

  const columns = {};
  for (const table of BACKUP_TABLES) columns[table] = await knex(table).columnInfo();

  const counts = {};
  await knex.transaction(async (trx) => {
    // jobs too: queued work points at the leads being replaced.
    await trx.raw('truncate table ' + [...BACKUP_TABLES, 'jobs'].map((t) => '"' + t + '"').join(', ') + ' cascade');
    for (const table of BACKUP_TABLES) {
      const rows = (await rowsOf(table)).map((r) => prepareRow(r, columns[table], { text }));
      if (expected && expected[table] != null && Number(expected[table]) !== rows.length) {
        throw new BackupError(table + ' should hold ' + expected[table] + ' rows but the file has ' + rows.length + '. It may have been edited or cut short; nothing was changed.');
      }
      for (let i = 0; i < rows.length; i += batch) await trx(table).insert(rows.slice(i, i + batch));
      counts[table] = rows.length;
    }
    // Work in flight when the backup was taken has no job any more - jobs are
    // not part of a backup. Left as it was, it would show as running forever.
    const interrupted = 'Interrupted: restored from a backup taken while this was running.';
    counts.interruptedSweeps = await trx('discovery_runs').whereIn('status', ['queued', 'running'])
      .update({ status: 'failed', error: interrupted, finished_at: new Date() });
    await trx('maintenance_runs').where('status', 'running').update({ status: 'failed', error: interrupted, finished_at: new Date() });
    await trx('runs').whereIn('status', ['draft', 'queued', 'running'])
      .update({ status: 'failed', updated_at: new Date() });
  });
  return counts;
}

/** Restore a JSON backup (Settings download before CSV, or scripts/backup.js). */
export function restoreBackup(knex, data, opts = {}) {
  return restoreInto(knex, { schema: data.schema, rowsOf: (t) => data.tables[t] || [], ...opts });
}

/* ------------------------------------------------------------------ */
/* CSV backups: a zip with one CSV per table                           */
/* ------------------------------------------------------------------ */

export const CSV_FORMAT = 'dudeai-backup-csv';

const CSV_README = [
  'DudeAI Sales Agent backup',
  '',
  'One CSV per table, every column, every row, as it was in the database when this',
  'backup was made. manifest.json says when, from which version, and how many rows',
  'each table holds.',
  '',
  'To restore: Settings > System > Data and backups > Restore from a file, and pick',
  'this zip as it is. A restore replaces everything in the app with these rows.',
  '',
  'Opening the CSVs in Excel or Google Sheets to read them is fine. Keep this zip',
  'unchanged for restoring - a spreadsheet that re-saves a file changes numbers,',
  'dates and empty values. An empty unquoted cell means "no value" (NULL); "" is an',
  'empty string. Columns holding JSON keep it as JSON text.',
  '',
].join('\r\n');

export const isZip = (buf) => Buffer.isBuffer(buf) && buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;

/** A table's columns in their defined order, with their types. */
export async function tableColumns(db, table) {
  const r = await db.raw(
    'select column_name, data_type from information_schema.columns where table_schema = current_schema() and table_name = ? order by ordinal_position',
    [table]
  );
  return r.rows.map((c) => ({ name: c.column_name, type: c.data_type }));
}

/**
 * The whole database as a zip of CSVs, read in one REPEATABLE READ snapshot -
 * the worker keeps writing while this runs. Each table streams into the zip a
 * page at a time, so only the compressed result is ever held in memory.
 */
export async function csvBackupZip(knex, { trigger = null, source = {} } = {}) {
  const zip = new ZipWriter();
  const counts = {};
  let schema = null;
  const trx = await knex.transaction();
  try {
    await trx.raw('set transaction isolation level repeatable read read only');
    schema = await latestMigration(trx);
    for (const table of BACKUP_TABLES) {
      const cols = await tableColumns(trx, table);
      const isJson = cols.map((c) => c.type === 'jsonb' || c.type === 'json');
      let n = 0;
      async function* lines() {
        // BOM, so Excel reads the UTF-8 business names correctly
        yield '﻿' + csvLine(cols.map((c) => c.name));
        let last = null;
        for (;;) {
          let q = trx(table).orderBy('id').limit(PAGE);
          if (last !== null) q = q.where('id', '>', last);
          const rows = await q;
          if (!rows.length) break;
          let chunk = '';
          for (const row of rows) {
            // JSON columns always as JSON text, so a JSON string survives as one
            chunk += csvLine(cols.map((c, i) => {
              const v = row[c.name];
              return isJson[i] && v !== null && v !== undefined ? JSON.stringify(v) : v;
            }));
            n++;
          }
          yield chunk;
          last = rows[rows.length - 1].id;
          if (rows.length < PAGE) break;
        }
      }
      await zip.add(table + '.csv', lines());
      counts[table] = n;
    }
  } finally {
    await trx.rollback().catch(() => {});
  }
  const createdAt = new Date().toISOString();
  const manifest = { format: CSV_FORMAT, version: BACKUP_VERSION, createdAt, schema, trigger, source, tables: BACKUP_TABLES, counts };
  await zip.add('manifest.json', [JSON.stringify(manifest, null, 2)]);
  await zip.add('README.txt', [CSV_README]);
  return { buffer: zip.finish(), counts, schema, createdAt };
}

/** Open and check a CSV backup zip. Throws BackupError with a reason a person can act on. */
export function readCsvBackup(buffer) {
  let zip;
  try {
    zip = readZip(buffer);
  } catch (e) {
    throw new BackupError('The file is not a readable backup zip (' + e.message + ').');
  }
  let manifest;
  try {
    const raw = zip.read('manifest.json');
    if (!raw) throw new BackupError('The zip has no manifest.json, so it is not a DudeAI backup.');
    manifest = JSON.parse(raw.toString('utf8'));
  } catch (e) {
    throw e instanceof BackupError ? e : new BackupError('The backup zip is damaged: ' + e.message);
  }
  if (manifest?.format !== CSV_FORMAT) throw new BackupError('The zip is not a DudeAI backup.');
  if (manifest.version !== BACKUP_VERSION) throw new BackupError('Backup format version ' + manifest.version + ' is not supported by this version of the app.');
  if (!Number(manifest.counts?.tenants)) throw new BackupError('The backup has no tenant, so there is nothing to restore into.');
  for (const table of BACKUP_TABLES) {
    if (manifest.counts?.[table] != null && !zip.names.includes(table + '.csv')) throw new BackupError('The backup zip is missing ' + table + '.csv.');
  }

  /** One table's rows as objects of column -> text (or null), read only when asked for. */
  const rows = (table) => {
    let buf;
    try {
      buf = zip.read(table + '.csv');
    } catch (e) {
      throw new BackupError('The backup zip is damaged: ' + e.message);
    }
    if (!buf) return [];
    let parsed;
    try {
      parsed = parseCsv(buf.toString('utf8'));
    } catch (e) {
      throw new BackupError(table + '.csv could not be read: ' + e.message);
    }
    const [header = [], ...lines] = parsed;
    return lines.map((line) => Object.fromEntries(header.map((h, i) => [h, line[i] ?? null])));
  };
  return { manifest, rows };
}

/** Restore a CSV backup zip. Every table must read back with the row count its manifest records. */
export function restoreCsvBackup(knex, csv, opts = {}) {
  return restoreInto(knex, { schema: csv.manifest.schema, rowsOf: (t) => csv.rows(t), text: true, expected: csv.manifest.counts, ...opts });
}

/**
 * Either kind of backup file, for an upload: the CSV zip from Settings, or the
 * gzipped JSON from scripts/backup.js and the earlier download.
 */
export function readAnyBackup(buffer) {
  if (isZip(buffer)) {
    const csv = readCsvBackup(buffer);
    return { kind: 'csv', createdAt: csv.manifest.createdAt, source: csv.manifest.source || null, counts: csv.manifest.counts,
      notes: csv.manifest.notes || [], restore: (knex) => restoreCsvBackup(knex, csv) };
  }
  const data = parseBackup(buffer);
  return { kind: 'json', createdAt: data.createdAt, source: data.source || null, counts: backupCounts(data),
    notes: data.notes || [], restore: (knex) => restoreBackup(knex, data) };
}
