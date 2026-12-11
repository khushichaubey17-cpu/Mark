import zlib from 'node:zlib';

/**
 * CSV and ZIP, just enough for backups, without a dependency.
 *
 * A backup is a zip of one CSV per table. The CSV follows the convention
 * Postgres COPY uses so it can be loaded back exactly: every value is quoted,
 * even an empty string, and an unquoted empty field means NULL - otherwise ""
 * and NULL collapse into one and a restore cannot tell them apart.
 */

/* ---------------- CRC-32 (zip checksums) ---------------- */

let table = null;
function crcTable() {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

/** CRC-32 of buf, continuing from prev. zlib has it from Node 22; the fallback is the same function. */
export function crc32(buf, prev = 0) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf, prev);
  const t = crcTable();
  let c = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ---------------- CSV ---------------- */

export function csvField(value) {
  if (value === null || value === undefined) return '';
  let s;
  if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'object') s = JSON.stringify(value);
  else s = String(value);
  return '"' + s.replace(/"/g, '""') + '"';
}

export const csvLine = (values) => values.map(csvField).join(',') + '\r\n';

/**
 * Rows of a CSV as arrays of strings, with null for an unquoted empty field.
 * Quoted fields may hold commas, quotes and line breaks.
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let started = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  const endField = () => {
    row.push(quoted ? field : field === '' ? null : field);
    field = '';
    quoted = false;
  };
  while (i < n) {
    const ch = text[i];
    if (ch === '"') {
      // a quoted field: copy up to the closing quote, "" being a literal quote
      quoted = true;
      started = true;
      i++;
      for (;;) {
        const j = text.indexOf('"', i);
        if (j < 0) throw new Error('a quoted value is never closed - the file is cut short');
        field += text.slice(i, j);
        if (text[j + 1] === '"') { field += '"'; i = j + 2; continue; }
        i = j + 1;
        break;
      }
      continue;
    }
    if (ch === ',') { endField(); started = true; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') {
      if (started || field !== '') { endField(); rows.push(row); }
      row = [];
      started = false;
      i++;
      continue;
    }
    field += ch;
    started = true;
    i++;
  }
  if (started || field !== '') { endField(); rows.push(row); }
  return rows;
}

/* ---------------- ZIP ---------------- */

function dosDateTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Builds a zip in memory. Entries are deflated as their content streams in. */
export class ZipWriter {
  constructor(date = new Date()) {
    this.parts = [];
    this.entries = [];
    this.offset = 0;
    this.stamp = dosDateTime(date);
  }

  /** Add a file from an iterable (sync or async) of strings or Buffers. */
  async add(name, chunks) {
    const deflate = zlib.createDeflateRaw({ level: 6 });
    const out = [];
    deflate.on('data', (c) => out.push(c));
    const finished = new Promise((resolve, reject) => { deflate.on('end', resolve); deflate.on('error', reject); });
    let crc = 0;
    let size = 0;
    for await (const chunk of chunks) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      if (!buf.length) continue;
      crc = crc32(buf, crc);
      size += buf.length;
      if (!deflate.write(buf)) await new Promise((r) => deflate.once('drain', r));
    }
    deflate.end();
    await finished;
    this.#entry(name, Buffer.concat(out), crc, size);
  }

  #entry(name, data, crc, size) {
    const nameBuf = Buffer.from(name, 'utf8');
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);              // version needed
    h.writeUInt16LE(0x0800, 6);          // names are UTF-8
    h.writeUInt16LE(8, 8);               // deflate
    h.writeUInt16LE(this.stamp.time, 10);
    h.writeUInt16LE(this.stamp.date, 12);
    h.writeUInt32LE(crc >>> 0, 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(size, 22);
    h.writeUInt16LE(nameBuf.length, 26);
    h.writeUInt16LE(0, 28);
    this.entries.push({ nameBuf, crc, csize: data.length, size, offset: this.offset });
    this.parts.push(h, nameBuf, data);
    this.offset += h.length + nameBuf.length + data.length;
  }

  finish() {
    const dir = [];
    let dirSize = 0;
    for (const e of this.entries) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);            // made by
      c.writeUInt16LE(20, 6);            // needed
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(8, 10);
      c.writeUInt16LE(this.stamp.time, 12);
      c.writeUInt16LE(this.stamp.date, 14);
      c.writeUInt32LE(e.crc >>> 0, 16);
      c.writeUInt32LE(e.csize, 20);
      c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(e.nameBuf.length, 28);
      c.writeUInt32LE(e.offset, 42);
      dir.push(c, e.nameBuf);
      dirSize += c.length + e.nameBuf.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(dirSize, 12);
    end.writeUInt32LE(this.offset, 16);
    return Buffer.concat([...this.parts, ...dir, end]);
  }
}

/**
 * Open a zip: its file names, and a reader that checks each file's checksum.
 * Works from the central directory, so archives re-zipped by other tools read too.
 */
export function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('not a zip file');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file, or cut short');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('the zip directory is damaged');
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    entries.set(buf.toString('utf8', p + 46, p + 46 + nameLen), {
      method: buf.readUInt16LE(p + 10),
      crc: buf.readUInt32LE(p + 16),
      csize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      offset: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  const read = (name) => {
    const e = entries.get(name);
    if (!e) return null;
    if (buf.readUInt32LE(e.offset) !== 0x04034b50) throw new Error(name + ' is damaged');
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const raw = buf.subarray(start, start + e.csize);
    let data;
    if (e.method === 8) data = zlib.inflateRawSync(raw);
    else if (e.method === 0) data = raw;
    else throw new Error(name + ' uses a compression this app cannot read');
    if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(name + ' is damaged (checksum mismatch)');
    return data;
  };
  return { names: [...entries.keys()], read };
}
