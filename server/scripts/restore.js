/**
 * Put a backup back.
 *
 *   node scripts/restore.js backups/<folder>/backup.json.gz --url https://your-app.example.com --yes
 *   node scripts/restore.js backups/<folder>/backup.json.gz --local --yes
 *
 * --url    uploads it to a running server (POST /api/settings/restore), logging
 *          in like scripts/backup.js does. The same as Settings > System > Restore.
 * --local  writes it straight into the database this folder is configured for
 *          (DATABASE_URL or PG* in server/.env) - a throwaway copy to test on.
 *
 * Either way it REPLACES everything in that database with the backup, in one
 * transaction. Without --yes it only says what it would do.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { readAnyBackup } from '../src/lib/backup.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a) => !a.startsWith('--') && a !== flag('--url'));
const url = flag('--url');
const local = args.includes('--local');
const yes = args.includes('--yes');

if (!file || (!url && !local) || (url && local)) {
  console.error('Usage: node scripts/restore.js <backup .zip or .json.gz> (--url https://your-app.example.com | --local) [--yes]');
  process.exit(2);
}

function credentials() {
  const env = process.env;
  if (env.BACKUP_PASSWORD) return { user: env.BACKUP_USERNAME || 'dudeai', password: env.BACKUP_PASSWORD };
  if (env.APP_PASSWORD) return { user: env.APP_USERNAME || 'dudeai', password: env.APP_PASSWORD };
  const envFile = path.join(repoRoot, '.env');
  if (fs.existsSync(envFile)) {
    const parsed = dotenv.parse(fs.readFileSync(envFile));
    if (parsed.APP_PASSWORD) return { user: parsed.APP_USERNAME || 'dudeai', password: parsed.APP_PASSWORD };
  }
  return null;
}

async function main() {
  const bytes = fs.readFileSync(file);
  // The CSV zip from Settings, or the gzipped JSON from scripts/backup.js.
  const backup = readAnyBackup(bytes);
  const counts = backup.counts;
  console.log('Backup from ' + (backup.createdAt || 'an unknown date') + (backup.source?.url || backup.source?.host ? ' (' + (backup.source.url || backup.source.host) + ')' : '')
    + ': ' + counts.leads + ' leads, ' + counts.discovery_runs + ' sweeps, ' + counts.activities + ' activities, ' + counts.users + ' users.');
  for (const n of backup.notes || []) console.log('  note: ' + n);

  const where = url ? url : 'the local database (' + (process.env.DATABASE_URL ? 'DATABASE_URL' : 'PG* settings') + ')';
  if (!yes) {
    console.log('\nThis would REPLACE everything in ' + where + ' with the backup. Run again with --yes to do it.');
    return;
  }

  if (url) {
    const cred = credentials();
    const res = await fetch(url.replace(/\/+$/, '') + '/api/settings/restore?confirm=replace-everything', {
      method: 'POST',
      headers: {
        'content-type': backup.kind === 'csv' ? 'application/zip' : 'application/gzip',
        ...(cred ? { authorization: 'Basic ' + Buffer.from(cred.user + ':' + cred.password).toString('base64') } : {}),
      },
      body: bytes,
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 404) throw new Error('That server has no restore endpoint - deploy this version first.');
    if (!res.ok) throw new Error('The server refused the restore (' + res.status + '): ' + (body.error || 'no reason given'));
    console.log('Restored on ' + url + ': ' + body.restored.leads + ' leads, ' + body.restored.discovery_runs + ' sweeps.');
    return;
  }

  const { default: knex } = await import('../src/db/knex.js');
  try {
    const restored = await backup.restore(knex);
    console.log('Restored into ' + where + ': ' + restored.leads + ' leads, ' + restored.discovery_runs + ' sweeps.');
  } finally {
    await knex.destroy();
  }
}

main().catch((e) => {
  console.error('Restore failed: ' + e.message);
  process.exitCode = 1;
});
