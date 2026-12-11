import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { csvLine, parseCsv, ZipWriter, readZip, crc32 } from './csvZip.js';
import { prepareRow, readCsvBackup, isZip, CSV_FORMAT, BACKUP_VERSION } from './backup.js';

test('CSV keeps NULL and an empty string apart, and every awkward character intact', () => {
  const tricky = [
    null, '', 'plain', 'comma, inside', 'quote " inside', 'two ""quotes""', 'line\nbreak', 'crlf\r\nbreak',
    '=SUM(A1)', '+919876543210', 'ಕನ್ನಡ · मराठी · ✓', '  spaces  ', 0, 42, -3.5, 1e-7, true, false,
  ];
  const text = '﻿' + csvLine(tricky.map((_, i) => 'c' + i)) + csvLine(tricky) + csvLine(tricky);
  const [header, a, b] = parseCsv(text);
  assert.equal(header[0], 'c0', 'the BOM is not part of the first column name');
  for (const row of [a, b]) {
    assert.equal(row.length, tricky.length);
    assert.equal(row[0], null, 'NULL comes back as NULL');
    assert.equal(row[1], '', 'an empty string comes back as an empty string');
    tricky.slice(2).forEach((v, i) => assert.equal(row[i + 2], String(v), 'column ' + (i + 2)));
  }
});

test('CSV writes dates as ISO and objects as JSON text', () => {
  const [[d, o]] = parseCsv(csvLine([new Date('2026-11-01T10:00:00.123Z'), { a: [1, 'x'], b: null }]));
  assert.equal(d, '2026-11-01T10:00:00.123Z');
  assert.deepEqual(JSON.parse(o), { a: [1, 'x'], b: null });
});

test('a CSV cut off inside a quoted value is refused, not half-read', () => {
  assert.throws(() => parseCsv('"id","name"\r\n"1","Clinic, Ko'), /never closed/);
});

test('a zip round-trips byte for byte, and its checksums match zlib', async () => {
  const zip = new ZipWriter();
  const big = 'x'.repeat(200000) + 'ಕನ್ನಡ';
  await zip.add('a.csv', ['"id"\r\n', '"1"\r\n']);
  await zip.add('big.txt', (async function* () { for (let i = 0; i < 5; i++) yield big; })());
  await zip.add('empty.csv', []);
  const buf = zip.finish();
  assert.ok(isZip(buf));
  const z = readZip(buf);
  assert.deepEqual(z.names, ['a.csv', 'big.txt', 'empty.csv']);
  assert.equal(z.read('a.csv').toString(), '"id"\r\n"1"\r\n');
  assert.equal(z.read('big.txt').toString(), big.repeat(5));
  assert.equal(z.read('empty.csv').length, 0);
  assert.equal(z.read('missing.csv'), null);
  const sample = Buffer.from('hello, crc');
  if (typeof zlib.crc32 === 'function') assert.equal(crc32(sample), zlib.crc32(sample));
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926, 'the standard CRC-32 check value');
});

test('a damaged or truncated zip is refused', async () => {
  const zip = new ZipWriter();
  await zip.add('a.csv', ['"id"\r\n"1"\r\n'.repeat(1000)]);
  const buf = zip.finish();
  assert.throws(() => readZip(buf.subarray(0, buf.length - 30)), /not a zip|damaged/);
  const flipped = Buffer.from(buf);
  flipped[60] ^= 0xff;                      // inside the compressed data
  assert.throws(() => readZip(flipped).read('a.csv'));
});

async function backupZip(manifest, files) {
  const zip = new ZipWriter();
  for (const [name, content] of Object.entries(files)) await zip.add(name, [content]);
  await zip.add('manifest.json', [JSON.stringify(manifest)]);
  return zip.finish();
}

test('a CSV backup reads back rows as column text, NULLs included', async () => {
  const buf = await backupZip(
    { format: CSV_FORMAT, version: BACKUP_VERSION, counts: { tenants: 1, leads: 2 }, tables: ['tenants', 'leads'] },
    {
      'tenants.csv': csvLine(['id', 'name']) + csvLine(['t1', 'Tanz']),
      'leads.csv': csvLine(['id', 'name', 'review_count', 'score_breakdown']) + csvLine(['a', 'Clinic, "Kothrud"', 120, '{"x":1}']) + csvLine(['b', '', null, null]),
    }
  );
  const backup = readCsvBackup(buf);
  assert.deepEqual(backup.rows('leads'), [
    { id: 'a', name: 'Clinic, "Kothrud"', review_count: '120', score_breakdown: '{"x":1}' },
    { id: 'b', name: '', review_count: null, score_breakdown: null },
  ]);
  assert.deepEqual(backup.rows('activities'), [], 'a table the zip does not carry reads as empty');
});

test('anything that is not a CSV backup is refused with a reason', async () => {
  assert.throws(() => readCsvBackup(Buffer.from('not a zip at all, just text')), /not a readable backup zip/);
  const noManifest = new ZipWriter();
  await noManifest.add('leads.csv', ['"id"\r\n']);
  assert.throws(() => readCsvBackup(noManifest.finish()), /no manifest/);
  assert.throws(() => readCsvBackup(Buffer.from([])), /not a readable/);
  const other = await backupZip({ format: 'something-else' }, {});
  assert.throws(() => readCsvBackup(other), /not a DudeAI backup/);
  const missing = await backupZip({ format: CSV_FORMAT, version: BACKUP_VERSION, counts: { tenants: 1, leads: 5 } }, { 'tenants.csv': csvLine(['id']) + csvLine(['t1']) });
  assert.throws(() => readCsvBackup(missing), /missing leads\.csv/);
});

test('CSV values go into the database as text, a re-saved empty cell as NULL', () => {
  const columns = { id: { type: 'text' }, name: { type: 'text' }, review_count: { type: 'integer' }, score_breakdown: { type: 'jsonb' }, gone: undefined };
  assert.deepEqual(
    prepareRow({ id: 'a', name: '', review_count: '', score_breakdown: '{"x":1}', gone: 'x' }, columns, { text: true }),
    { id: 'a', name: '', review_count: null, score_breakdown: '{"x":1}' }
  );
});
