import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import knex from '../knex.js';
import { readContacts, insertContacts } from '../lib/contactImport.js';

const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};

const limit = Number(flag('--limit', 0)) || 0;
const batchSize = Number(flag('--batch', 5000)) || 5000;
const country = flag('--country', 'US');
const force = args.includes('--force');
const sources = args.filter((a) => !a.startsWith('--'));

if (!sources.length) {
  console.error('Usage: node lead-migration/scripts/import-contacts.js [--limit N] [--batch N] [--country US] [--force] <file.xlsx|file.csv|drive:FILE_ID>...');
  process.exit(1);
}

async function download(id, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contacts-'));
  const dest = path.join(dir, name);
  const url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error(`Drive download failed: ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
      return { file: dest, dir };
    } catch (e) {
      if (attempt >= 5) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      console.log(`[retry] ${name} attempt ${attempt} failed: ${e.cause?.code || e.message}`);
      await new Promise((r) => setTimeout(r, attempt * 15000));
    }
  }
}

async function importOne(source) {
  let file = source;
  let tmpDir = null;
  let label = path.basename(source);
  if (source.startsWith('drive:')) {
    const id = source.slice(6);
    label = `drive-${id}.xlsx`;
    const done = await knex('contact_import_files').where({ source_file: label }).first();
    if (done && done.status === 'done' && !force) {
      console.log(`[skip] ${label} already imported`);
      return;
    }
    console.log(`[get] ${label}`);
    const d = await download(id, label);
    file = d.file;
    tmpDir = d.dir;
  } else {
    const done = await knex('contact_import_files').where({ source_file: label }).first();
    if (done && done.status === 'done' && !force) {
      console.log(`[skip] ${label} already imported`);
      return;
    }
  }

  await knex('contact_import_files')
    .insert({ source_file: label, status: 'running', rows_read: 0, rows_loaded: 0, rows_duplicate: 0, rows_rejected: 0 })
    .onConflict('source_file')
    .merge({ status: 'running', error: null, started_at: knex.fn.now(), finished_at: null });

  let read = 0;
  let loaded = 0;
  let rejected = 0;
  let batch = [];
  const started = Date.now();
  const flush = async () => {
    if (!batch.length) return;
    loaded += await insertContacts(knex, batch);
    batch = [];
  };

  try {
    for await (const contact of readContacts(file, { sourceFile: label, defaultCountry: country, onReject: () => rejected++ })) {
      read++;
      batch.push(contact);
      if (batch.length >= batchSize) {
        await flush();
        if (read % (batchSize * 20) === 0) {
          const rate = Math.round(read / ((Date.now() - started) / 1000));
          console.log(`[${label}] read ${read} loaded ${loaded} (${rate}/s)`);
        }
      }
      if (limit && read >= limit) break;
    }
    await flush();
    await knex('contact_import_files')
      .where({ source_file: label })
      .update({
        status: limit ? 'partial' : 'done',
        rows_read: read + rejected,
        rows_loaded: loaded,
        rows_duplicate: read - loaded,
        rows_rejected: rejected,
        finished_at: knex.fn.now(),
      });
    console.log(`[done] ${label}: read ${read + rejected}, loaded ${loaded}, duplicate ${read - loaded}, rejected ${rejected}`);
  } catch (e) {
    await knex('contact_import_files').where({ source_file: label }).update({ status: 'failed', error: e.message, finished_at: knex.fn.now() });
    throw e;
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

try {
  for (const s of sources) await importOne(s);
} finally {
  await knex.destroy();
}
