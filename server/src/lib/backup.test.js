import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parseBackup, prepareRow, backupCounts, BackupError, BACKUP_FORMAT, BACKUP_VERSION, BACKUP_TABLES } from './backup.js';

const minimal = (tables = {}) => ({
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  createdAt: '2026-11-01T10:00:00.000Z',
  tables: { tenants: [{ id: 't1', name: 'Tanz' }], ...tables },
});

test('a backup reads back gzipped or plain', () => {
  const doc = minimal({ leads: [{ id: 'ld_1', name: 'Clinic' }] });
  const gz = zlib.gzipSync(JSON.stringify(doc));
  assert.equal(parseBackup(gz).tables.leads[0].name, 'Clinic');
  assert.equal(parseBackup(Buffer.from(JSON.stringify(doc))).tables.leads[0].name, 'Clinic');
});

test('a file cut short while downloading is refused, not half-restored', () => {
  const gz = zlib.gzipSync(JSON.stringify(minimal({ leads: Array.from({ length: 500 }, (_, i) => ({ id: 'ld_' + i, name: 'x'.repeat(50) })) })));
  assert.throws(() => parseBackup(gz.subarray(0, Math.floor(gz.length / 2))), (e) => e instanceof BackupError && /cut short/.test(e.message));
});

test('anything that is not a backup is refused with a reason', () => {
  assert.throws(() => parseBackup(Buffer.alloc(0)), /empty/);
  assert.throws(() => parseBackup(Buffer.from('hello')), /not a backup/);
  assert.throws(() => parseBackup(Buffer.from(JSON.stringify({ format: 'other' }))), /not a DudeAI backup/);
  assert.throws(() => parseBackup(Buffer.from(JSON.stringify({ ...minimal(), version: 99 }))), /version 99/);
  assert.throws(() => parseBackup(Buffer.from(JSON.stringify(minimal({ jobs: [] })))), /unknown table: jobs/);
  assert.throws(() => parseBackup(Buffer.from(JSON.stringify(minimal({ leads: {} })))), /not a list/);
  assert.throws(() => parseBackup(Buffer.from(JSON.stringify({ ...minimal(), tables: { leads: [] } }))), /no tenant/);
});

test('rows are shaped to the columns this database has', () => {
  const columns = { id: { type: 'text' }, categories: { type: 'jsonb' }, params: { type: 'jsonb' }, note: { type: 'text' }, created_at: { type: 'timestamp with time zone' } };
  const row = prepareRow({
    id: 'run_1',
    categories: ['dental_clinic', 'salon'],     // an array must arrive as JSON, not a Postgres array
    params: { source: 'combined', reports: [{ n: 1 }] },
    note: null,
    created_at: '2026-11-01T10:00:00.000Z',
    retired_column: 'gone in this version',     // dropped, not an insert error
    gaps: ['an API-only extra'],
  }, columns);
  assert.deepEqual(Object.keys(row).sort(), ['categories', 'created_at', 'id', 'note', 'params']);
  assert.equal(row.categories, '["dental_clinic","salon"]');
  assert.equal(row.params, '{"source":"combined","reports":[{"n":1}]}');
  assert.equal(row.note, null);
  assert.equal(row.created_at, '2026-11-01T10:00:00.000Z');
});

test('counts cover every table, absent ones as zero', () => {
  const counts = backupCounts(minimal({ leads: [{ id: 'a' }, { id: 'b' }] }));
  assert.deepEqual(Object.keys(counts), BACKUP_TABLES);
  assert.equal(counts.leads, 2);
  assert.equal(counts.tenants, 1);
  assert.equal(counts.activities, 0);
});

test('restore order puts every parent before its children', () => {
  const at = (t) => BACKUP_TABLES.indexOf(t);
  assert.ok(at('tenants') < at('users'));
  assert.ok(at('users') < at('leads'), 'leads.assigned_to references users');
  for (const child of ['activities', 'lead_stage_history', 'ai_suggestions', 'proposals']) assert.ok(at('leads') < at(child), child);
  assert.ok(!BACKUP_TABLES.includes('jobs'), 'queued work is not data - a restored queue would re-run old jobs');
});
