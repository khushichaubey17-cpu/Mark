import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { SHEET_BREAK, readXlsxRows, readCsvRows, readContacts, mapHeaders, toContact, buildDedupeKey } from './contactImport.js';

function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(text), 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(text), 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function tmp(name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

const SHARED = ['First Name', 'Last Name', 'Company Name', 'Email', 'Country', 'Phone', 'Ann', 'Lee', 'Bossardt &amp; Co', 'ann@bossardt.com', 'USA'];
const SHEET = `<worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c></row>
<row r="2"><c r="A2" t="s"><v>6</v></c><c r="B2" t="s"><v>7</v></c><c r="C2" t="s"><v>8</v></c><c r="D2" t="s"><v>9</v></c><c r="E2" t="s"><v>10</v></c><c r="F2"><v>9528315408</v></c></row>
<row r="3"/>
<row r="4"><c r="C4" t="inlineStr"><is><t>No Email Ltd</t></is></c></row>
</sheetData></worksheet>`;

test('reads shared strings, numbers, skips empty rows', async () => {
  const file = tmp('a.xlsx', zip({
    'xl/sharedStrings.xml': `<sst>${SHARED.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': SHEET,
  }));
  const rows = [];
  for await (const r of readXlsxRows(file)) if (r !== SHEET_BREAK) rows.push(r);
  assert.equal(rows[1][2], 'Bossardt & Co');
  assert.equal(rows[1][5], '9528315408');
  assert.equal(rows[3][2], 'No Email Ltd');
});

test('maps headers and builds contacts', async () => {
  const file = tmp('b.xlsx', zip({
    'xl/sharedStrings.xml': `<sst>${SHARED.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': SHEET,
  }));
  const out = [];
  let rejected = 0;
  for await (const c of readContacts(file, { sourceFile: 'b', onReject: () => rejected++ })) out.push(c);
  assert.equal(out.length, 2);
  assert.equal(out[0].email, 'ann@bossardt.com');
  assert.equal(out[0].country_code, 'US');
  assert.equal(out[0].phone_normalized, '+19528315408');
  assert.equal(out[0].dedupe_key, 'e:ann@bossardt.com');
  assert.match(out[1].dedupe_key, /^h:[0-9a-f]{40}$/);
  assert.equal(rejected, 0);
});

test('csv with quotes, embedded commas and newlines', async () => {
  const file = tmp('c.csv', '\ufeffFirst Name,Company,Email\r\n"Ann","Foo, Inc ""X""",a@foo.com\r\nBob,"Two\nLines",\r\n');
  const rows = [];
  for await (const r of readCsvRows(file)) rows.push(r);
  assert.deepEqual(rows[1], ['Ann', 'Foo, Inc "X"', 'a@foo.com']);
  assert.deepEqual(rows[2], ['Bob', 'Two\nLines', '']);
});

test('rejects rows with no company and no valid email', () => {
  const map = mapHeaders(['First Name', 'Email']);
  assert.equal(toContact(['Ann', 'not-an-email'], map, 'x'), null);
});

test('dedupe key prefers email', () => {
  assert.equal(buildDedupeKey({ email: 'a@b.com', company: 'X' }), 'e:a@b.com');
});

test('reads every sheet, each with its own header, and skips sheets without contacts', async () => {
  const strings = ['Notes', 'hello', 'Email', 'Company', 'a@x.com', 'X Co', 'b@y.com', 'Y Co'];
  const file = tmp('d.xlsx', zip({
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>2</v></c><c r="B1" t="s"><v>3</v></c></row><row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet10.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>3</v></c><c r="B1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>7</v></c><c r="B2" t="s"><v>6</v></c></row></sheetData></worksheet>',
  }));
  const out = [];
  for await (const c of readContacts(file, { sourceFile: 'd' })) out.push(c);
  assert.deepEqual(out.map((c) => [c.company, c.email]), [['X Co', 'a@x.com'], ['Y Co', 'b@y.com']]);
});
