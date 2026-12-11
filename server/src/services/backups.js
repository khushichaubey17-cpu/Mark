import knex from '../db/knex.js';
import config from '../config.js';
import { uid, HttpError } from '../lib/util.js';
import { csvBackupZip, readCsvBackup, restoreCsvBackup } from '../lib/backup.js';
import { enqueue, registerHandler, pauseWorker, resumeWorker, waitForIdle } from '../lib/queue.js';

/**
 * Backups kept inside the database.
 *
 * Each one is the zip of per-table CSVs that Settings downloads, stored in
 * backup_snapshots. Taken once a day, when the app starts after a deploy or a
 * restart, before every restore, and by hand. The newest BACKUP_KEEP are kept.
 *
 * Nothing outside the app can reach them - Postgres only listens inside the
 * container - and nothing in the app deletes one except the retention below.
 * They share the database's volume, though: they protect against mistakes,
 * not against losing the volume. The downloaded zip is the copy for that.
 */

export const TRIGGERS = {
  manual: 'Saved by hand',
  daily: 'Daily',
  startup: 'App started (deploy or restart)',
  before_restore: 'Before a restore',
};

const HOUR = 3600000;
const DAY = 24 * HOUR;

const SUMMARY = ['id', 'created_at', 'trigger', 'schema', 'counts', 'bytes', 'note'];

export async function listBackups() {
  const rows = await knex('backup_snapshots').orderBy('created_at', 'desc').select(SUMMARY);
  return rows.map((r) => ({ ...r, label: TRIGGERS[r.trigger] || r.trigger }));
}

/** Keep the newest `keep`; `protect` ids are never removed (the one being restored from). */
export async function pruneBackups({ keep = config.backups.keep, protect = [] } = {}) {
  const newest = await knex('backup_snapshots').orderBy('created_at', 'desc').limit(keep).pluck('id');
  if (!newest.length) return 0;
  return knex('backup_snapshots').whereNotIn('id', [...newest, ...protect]).del();
}

/** Back up the whole database into backup_snapshots. */
export async function takeBackup({ trigger = 'manual', note = null, protect = [] } = {}) {
  const t0 = Date.now();
  const { buffer, counts, schema, createdAt } = await csvBackupZip(knex, { trigger });
  const row = {
    id: uid('bk_'),
    created_at: createdAt,
    trigger,
    schema,
    counts: JSON.stringify(counts),
    bytes: buffer.length,
    data: buffer,
    note,
  };
  await knex('backup_snapshots').insert(row);
  const pruned = await pruneBackups({ protect });
  console.log('[backup] saved a ' + trigger + ' backup in the database: ' + counts.leads + ' leads, '
    + counts.discovery_runs + ' sweeps, ' + (buffer.length / 1048576).toFixed(1) + ' MB in '
    + ((Date.now() - t0) / 1000).toFixed(1) + 's' + (pruned ? '; removed ' + pruned + ' older one(s)' : ''));
  return { id: row.id, created_at: createdAt, trigger, label: TRIGGERS[trigger] || trigger, schema, counts, bytes: buffer.length, note };
}

/** The stored zip, for downloading. */
export async function backupFile(id) {
  return knex('backup_snapshots').where({ id }).first('data', 'created_at', 'trigger');
}

const runningSweep = () => knex('jobs').where('status', 'running').whereIn('kind', ['discovery', 'foreign_deals', 'platform_run']).first('id');

/**
 * Run a restore with the job worker held still. A restore replaces every
 * table, jobs included; a sweep or audit still running would keep writing its
 * old leads into the restored database. A sweep is too long to wait for, so
 * it is refused; short jobs get a minute to finish.
 */
export async function withJobsPaused(fn) {
  if (await runningSweep()) throw new HttpError(409, 'A sweep is running. Wait for it to finish, or cancel it in Discovery, then restore.');
  pauseWorker();
  try {
    if (!(await waitForIdle(60000))) {
      throw new HttpError(409, 'Background jobs were still running after a minute, so nothing was changed. Try the restore again in a moment.');
    }
    if (await runningSweep()) throw new HttpError(409, 'A sweep started while the restore was waiting. Nothing was changed.');
    return await fn();
  } finally {
    resumeWorker();
  }
}

/**
 * Put a stored backup back. The current state is backed up first, so a
 * restore of the wrong one can itself be undone.
 */
export async function restoreFromBackup(id) {
  const snap = await knex('backup_snapshots').where({ id }).first();
  if (!snap) throw new HttpError(404, 'That backup is not stored any more.');
  const csv = readCsvBackup(snap.data);
  const { before, restored } = await withJobsPaused(async () => {
    const before = await takeBackup({
      trigger: 'before_restore',
      note: 'Taken before restoring the backup from ' + new Date(snap.created_at).toISOString(),
      protect: [id],
    });
    return { before, restored: await restoreCsvBackup(knex, csv) };
  });
  console.log('[backup] restored the backup from ' + new Date(snap.created_at).toISOString() + ': '
    + restored.leads + ' leads, ' + restored.discovery_runs + ' sweeps');
  return { restored, createdAt: snap.created_at, undo: before.id };
}

/* ---------------- automatic backups ---------------- */

/**
 * Queue an automatic backup when one is due: there is something to keep, the
 * newest backup is older than minGapMs, and none is queued already. An empty
 * database is not backed up automatically - it would only push the good ones
 * out of the retention window.
 */
export async function queueBackupIfDue(trigger, minGapMs) {
  const [{ n }] = await knex('leads').count('* as n');
  if (!Number(n) && !Number((await knex('foreign_deals').count('* as n').first()).n) && !Number((await knex('accounts').count('* as n').first()).n)) return null;
  const last = await knex('backup_snapshots').orderBy('created_at', 'desc').first('created_at');
  if (last && Date.now() - new Date(last.created_at).getTime() < minGapMs) return null;
  const pending = await knex('jobs').where('kind', 'backup_snapshot').whereIn('status', ['queued', 'running']).first('id');
  if (pending) return null;
  const tenant = await knex('tenants').orderBy('created_at').first('id');
  if (!tenant) return null;
  return enqueue({ tenantId: tenant.id, kind: 'backup_snapshot', payload: { trigger } });
}

let timer = null;
let startup = null;

export function startBackupScheduler() {
  if (!config.backups.auto || timer) return;
  const warn = (e) => console.warn('[backup] could not schedule a backup:', e.message);
  // Shortly after start: the state this deploy or restart began from.
  startup = setTimeout(() => queueBackupIfDue('startup', HOUR).catch(warn), config.backups.startupDelayMs);
  startup.unref?.();
  timer = setInterval(() => queueBackupIfDue('daily', DAY).catch(warn), HOUR);
  timer.unref?.();
}

export function stopBackupScheduler() {
  if (startup) clearTimeout(startup);
  if (timer) clearInterval(timer);
  startup = null;
  timer = null;
}

registerHandler('backup_snapshot', ({ trigger }) => takeBackup({ trigger: TRIGGERS[trigger] ? trigger : 'daily' }));
