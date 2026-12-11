/**
 * Back up a running DudeAI server into backups/<host>-<time>/ on this machine.
 *
 *   node scripts/backup.js https://your-app.example.com
 *
 * Logs in with APP_USERNAME / APP_PASSWORD: from BACKUP_USERNAME/BACKUP_PASSWORD
 * or APP_USERNAME/APP_PASSWORD in the environment, otherwise from the repo-root
 * .env, which is the production env file. Nothing is written to the server.
 *
 * A server that has GET /api/settings/backup hands over the whole database in
 * one file. One that predates it (the version deployed before this script
 * existed) does not, so the same file is assembled from the API it does have:
 * every lead row in full, every sweep, activity, stage change, proposal, AI
 * draft, user, package and setting. Both restore through Settings > System or
 * scripts/restore.js.
 *
 * Output, in a new folder:
 *   backup.json.gz   the backup itself
 *   leads.csv        every lead, the same export the Review screen gives (opens in Excel)
 *   manifest.json    what was saved, row counts, checks, anything that could not be
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import dotenv from 'dotenv';
import { parseBackup, backupCounts, BACKUP_FORMAT, BACKUP_VERSION } from '../src/lib/backup.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const target = args.find((a) => /^https?:\/\//i.test(a));
if (!target) {
  console.error('Usage: node scripts/backup.js https://your-app.example.com [--out <folder>]');
  process.exit(2);
}
const base = target.replace(/\/+$/, '');
const host = new URL(base).host;

function credentials() {
  const env = process.env;
  if (env.BACKUP_PASSWORD) return { user: env.BACKUP_USERNAME || 'dudeai', password: env.BACKUP_PASSWORD, from: 'BACKUP_PASSWORD' };
  if (env.APP_PASSWORD) return { user: env.APP_USERNAME || 'dudeai', password: env.APP_PASSWORD, from: 'APP_PASSWORD' };
  const file = path.join(repoRoot, '.env');
  if (fs.existsSync(file)) {
    const parsed = dotenv.parse(fs.readFileSync(file));
    if (parsed.APP_PASSWORD) return { user: parsed.APP_USERNAME || 'dudeai', password: parsed.APP_PASSWORD, from: path.relative(process.cwd(), file) || '.env' };
  }
  return null;
}

const cred = credentials();
const headers = cred ? { authorization: 'Basic ' + Buffer.from(cred.user + ':' + cred.password).toString('base64') } : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(pathname, { allow404 = false } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(base + pathname, { headers });
    } catch (e) {
      if (attempt < 5) { await sleep(1000 * attempt); continue; }
      throw new Error('Could not reach ' + base + pathname + ': ' + e.message);
    }
    if (res.status === 401) {
      throw new Error('The server refused the login (401). Set BACKUP_USERNAME and BACKUP_PASSWORD to the app login, or check APP_USERNAME/APP_PASSWORD in .env.');
    }
    if (res.status === 404 && allow404) return null;
    if ((res.status >= 500 || res.status === 429) && attempt < 5) { await sleep(1500 * attempt); continue; }
    if (!res.ok) throw new Error(pathname + ' answered ' + res.status + ': ' + (await res.text()).slice(0, 300));
    return res;
  }
}
const json = async (pathname) => (await http(pathname)).json();

/** Run fn over items, `limit` at a time. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

/** The id column of the CSV export. Fields can hold quoted commas and newlines, so it is parsed, not split. */
function csvIds(text) {
  const ids = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let field = '';
  let col = 0;
  let quoted = false;
  let row = 0;
  for (; i <= text.length; i++) {
    const ch = text[i];
    if (ch === undefined) {
      if (row > 0 && field) ids.push(field);
      break;
    }
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { if (col === 0) field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else if (col === 0) field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { col++; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') {
      if (row > 0 && field) ids.push(field);
      row++; col = 0; field = '';
      continue;
    }
    if (col === 0) field += ch;
  }
  return ids;
}

/** Keys the lead list adds for the screen; they are not columns. */
const LEAD_VIEW_KEYS = ['gaps', 'discoveryMeta', 'valueTier', 'confidenceLevel', 'missingData', 'deal', 'pitch', 'app',
  'exclusionLabel', 'package', 'links', 'assignee_name'];

async function assembleFromApi(outDir, notes) {
  const tables = {};
  const step = (s) => process.stdout.write(s);

  step('settings, users, packages, services... ');
  tables.tenants = [await json('/api/settings/tenant')];
  tables.users = (await json('/api/settings/users')).map(({ openLeads, ...u }) => u);
  tables.packages = await json('/api/settings/packages');
  tables.service_catalog = (await json('/api/settings/catalog')).rows;
  tables.scoring_configs = await json('/api/settings/scoring/history');
  if (tables.scoring_configs.length >= 20) notes.push('Scoring settings: the server lists the 20 most recent versions; older ones are not in this backup.');
  tables.areas = await json('/api/discovery/areas');
  step('ok\nsweeps... ');
  tables.discovery_runs = await json('/api/discovery/runs?limit=1000000');
  step(tables.discovery_runs.length + '\n');

  step('lead list... ');
  const csv = await (await http('/api/leads/export.csv?includeDisqualified=true&limit=1000000')).text();
  fs.writeFileSync(path.join(outDir, 'leads.csv'), csv);
  const ids = [...new Set(csvIds(csv))];
  step(ids.length + ' leads\n');

  const chunks = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  let fetched = 0;
  const pages = await pool(chunks, 4, async (chunk) => {
    const rows = await json('/api/leads?includeDisqualified=true&limit=500&ids=' + chunk.join(','));
    fetched += rows.length;
    step('\rfull lead rows... ' + fetched + '/' + ids.length);
    return rows;
  });
  step('\n');
  tables.leads = pages.flat().map((row) => {
    const lead = { ...row };
    for (const k of LEAD_VIEW_KEYS) delete lead[k];
    return lead;
  });
  const got = new Set(tables.leads.map((l) => l.id));
  const missing = ids.filter((id) => !got.has(id));
  if (missing.length) notes.push(missing.length + ' lead(s) were listed but could not be read back - deleted while the backup ran? ' + missing.slice(0, 5).join(', '));

  // Activities, stage history and proposals only come with a single lead.
  tables.activities = [];
  tables.lead_stage_history = [];
  tables.proposals = [];
  let done = 0;
  let capped = 0;
  await pool(tables.leads, 8, async (lead) => {
    const d = await json('/api/leads/' + encodeURIComponent(lead.id));
    tables.activities.push(...(d.activities || []));
    tables.lead_stage_history.push(...(d.history || []));
    tables.proposals.push(...(d.proposals || []));
    if ((d.activities || []).length >= 50 || (d.history || []).length >= 50) capped++;
    done++;
    if (done % 25 === 0 || done === tables.leads.length) step('\ractivities, stage history, proposals... ' + done + '/' + tables.leads.length);
  });
  step('\n');
  if (capped) notes.push(capped + ' lead(s) have 50 or more activities or stage changes; the server returns the latest 50 of each, so older ones may be missing.');

  step('AI drafts... ');
  tables.ai_suggestions = (await json('/api/ai/suggestions?limit=100000000')).map(({ lead_name, ...s }) => s);
  step(tables.ai_suggestions.length + '\n');
  tables.dnc = await json('/api/settings/dnc');
  if (tables.dnc.length >= 500) notes.push('Do-not-contact: the server lists the newest 500 entries; older ones are not in this backup.');
  tables.maintenance_runs = (await json('/api/settings/maintenance')).runs || [];
  tables.lead_suppressions = [];
  tables.api_usage = [];
  notes.push('Not in this backup, because this server version has no way to read them: the suppression list (keys that stop merged or purged leads coming back in a sweep) and the per-call API usage log. Leads, sweeps and pipeline are complete.');

  return tables;
}

async function main() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const outDir = path.resolve(flag('--out') || path.join(repoRoot, 'backups', host.replace(/[^a-z0-9.-]/gi, '_') + '-' + stamp));
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, 'backup.json.gz');
  const notes = [];

  console.log('Backing up ' + base + (cred ? ' as ' + cred.user + ' (password from ' + cred.from + ')' : ' without a login'));
  const health = await json('/api/meta/health');
  if (!health?.db?.ok) throw new Error('The server says its database is not reachable: ' + (health?.db?.error || 'unknown'));
  const leadsBefore = (await json('/api/leads/count?includeDisqualified=true')).count;
  console.log('The server reports ' + leadsBefore + ' leads.');

  let method;
  const direct = await http('/api/settings/backup', { allow404: true });
  if (direct) {
    method = 'database';
    console.log('The server can dump its whole database - downloading it.');
    await pipeline(Readable.fromWeb(direct.body), fs.createWriteStream(file));
    const csv = await (await http('/api/leads/export.csv?includeDisqualified=true&limit=1000000')).text();
    fs.writeFileSync(path.join(outDir, 'leads.csv'), csv);
  } else {
    method = 'api';
    console.log('This server version has no backup download, so the backup is assembled from its API.');
    const tables = await assembleFromApi(outDir, notes);
    const counts = Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.length]));
    const doc = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      schema: null,
      source: { method: 'api', url: base, host },
      tables,
      counts,
      notes,
    };
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(doc)));
  }

  // Read back what was written: a backup that cannot be opened is not one.
  const bytes = fs.readFileSync(file);
  const data = parseBackup(bytes);
  const counts = backupCounts(data);
  const leadsAfter = (await json('/api/leads/count?includeDisqualified=true')).count;
  const checks = {
    fileOpens: true,
    leadsInBackup: counts.leads,
    leadsOnServerBefore: leadsBefore,
    leadsOnServerAfter: leadsAfter,
    leadsMatch: counts.leads === leadsBefore || counts.leads === leadsAfter,
    sweepsInBackup: counts.discovery_runs,
    leadsWithUnknownSweep: data.tables.leads.filter((l) => l.run_id && !data.tables.discovery_runs.some((r) => r.id === l.run_id)).length,
  };
  if (!checks.leadsMatch) notes.push('Lead count changed while the backup ran (' + leadsBefore + ' -> ' + leadsAfter + '; backup has ' + counts.leads + '). A sweep or cleanup was probably running.');

  const manifest = {
    server: base,
    method,
    createdAt: data.createdAt,
    schema: data.schema,
    file: 'backup.json.gz',
    bytes: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    counts,
    checks,
    notes: [...(data.notes || []), ...notes.filter((n) => !(data.notes || []).includes(n))],
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log('\nSaved to ' + outDir);
  console.log('  ' + counts.leads + ' leads, ' + counts.discovery_runs + ' sweeps, ' + counts.activities + ' activities, '
    + counts.proposals + ' proposals, ' + counts.ai_suggestions + ' AI drafts, ' + counts.users + ' users');
  console.log('  backup.json.gz ' + (bytes.length / 1048576).toFixed(1) + ' MB, opens and checks out' + (checks.leadsMatch ? '' : ' - but see the note below'));
  for (const n of manifest.notes) console.log('  note: ' + n);
}

// exitCode, not exit(): exiting with fetch sockets still closing trips a libuv
// assertion on Windows.
main().catch((e) => {
  console.error('\nBackup failed: ' + e.message);
  process.exitCode = 1;
});
