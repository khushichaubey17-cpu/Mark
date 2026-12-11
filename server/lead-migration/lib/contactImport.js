import fs from 'node:fs';
import { createInflateRaw } from 'node:zlib';
import { createHash } from 'node:crypto';
import { normalizePhone, normalizeHost } from '../../src/lib/util.js';

const FIELD_ALIASES = {
  first_name: ['first name', 'firstname', 'first'],
  last_name: ['last name', 'lastname', 'last', 'surname'],
  title: ['title', 'job title', 'designation'],
  company: ['company', 'company name', 'business name', 'business', 'organization'],
  address: ['address', 'street', 'street address', 'address 1', 'mailing address'],
  city: ['city', 'town', 'primary city'],
  state: ['state', 'state code', 'province', 'region', 'primary state'],
  postal_code: ['zip', 'zip code', 'zipcode', 'postal code', 'pincode', 'postcode'],
  country: ['country', 'country code'],
  phone: ['phone', 'phone number', 'telephone', 'mobile', 'contact number'],
  website: ['website', 'web', 'url', 'domain', 'web address'],
  email: ['email', 'email address', 'e-mail', 'mail'],
  revenue_band: ['revenue', 'annual revenue', 'sales volume'],
  employee_band: ['employees', 'employee size', 'employee count', 'no of employees', 'company size', 'employee'],
  industry: ['industry', 'category', 'sector'],
  sub_industry: ['sub industry', 'subindustry', 'sub category', 'subcategory'],
};

const ALIAS_LOOKUP = new Map();
for (const [field, names] of Object.entries(FIELD_ALIASES)) {
  for (const n of names) ALIAS_LOOKUP.set(n, field);
}

const COUNTRY_NAMES = new Map([
  ['usa', 'US'],
  ['us', 'US'],
  ['u.s.', 'US'],
  ['u.s.a.', 'US'],
  ['united states', 'US'],
  ['united states of america', 'US'],
  ['canada', 'CA'],
  ['united kingdom', 'GB'],
  ['uk', 'GB'],
  ['india', 'IN'],
  ['australia', 'AU'],
]);

const EMAIL_RE = /^[^\s@,;:<>()[\]"]+@[^\s@,;:<>()[\]"]+\.[a-z]{2,}$/i;

export function headerField(header) {
  const key = String(header ?? '')
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return ALIAS_LOOKUP.get(key) || null;
}

export function mapHeaders(headerRow) {
  const map = [];
  const seen = new Set();
  headerRow.forEach((h, i) => {
    const field = headerField(h);
    if (field && !seen.has(field)) {
      seen.add(field);
      map.push([i, field]);
    }
  });
  return map;
}

function clean(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (!s || /^(n\/?a|null|none|-+|\.)$/i.test(s)) return null;
  return s;
}

export function normalizeCountry(v) {
  const s = clean(v);
  if (!s) return null;
  const known = COUNTRY_NAMES.get(s.toLowerCase());
  if (known) return known;
  return /^[a-z]{2}$/i.test(s) ? s.toUpperCase() : s;
}

function normalizePostal(v) {
  const s = clean(v);
  if (!s) return null;
  if (/^\d{1,4}$/.test(s)) return s.padStart(5, '0');
  return s.replace(/\.0+$/, '');
}

export function buildDedupeKey(row) {
  if (row.email) return 'e:' + row.email;
  const parts = [row.company, row.first_name, row.last_name, row.phone_normalized || row.postal_code]
    .map((p) => String(p ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''))
    .join('|');
  return 'h:' + createHash('sha1').update(parts).digest('hex');
}

export function toContact(values, map, sourceFile, defaultCountry = 'US') {
  const raw = {};
  for (const [i, field] of map) raw[field] = values[i];

  const company = clean(raw.company);
  const first = clean(raw.first_name);
  const last = clean(raw.last_name);
  const emailRaw = clean(raw.email);
  const email = emailRaw && EMAIL_RE.test(emailRaw) ? emailRaw.toLowerCase() : null;
  const country = normalizeCountry(raw.country) || defaultCountry;
  const phone = clean(raw.phone);
  const phoneNormalized = phone ? normalizePhone(phone, country.length === 2 ? country : defaultCountry) : null;
  const website = clean(raw.website);

  if (!company && !first && !last && !email) return null;
  if (!email && !company) return null;

  const state = clean(raw.state);
  const row = {
    first_name: first,
    last_name: last,
    title: clean(raw.title),
    company,
    address: clean(raw.address),
    city: clean(raw.city),
    state: state && state.length <= 3 ? state.toUpperCase() : state,
    postal_code: normalizePostal(raw.postal_code),
    country_code: country,
    phone,
    phone_normalized: phoneNormalized,
    email,
    website,
    website_host: website ? normalizeHost(website) : null,
    revenue_band: clean(raw.revenue_band),
    employee_band: clean(raw.employee_band),
    industry: clean(raw.industry),
    sub_industry: clean(raw.sub_industry),
    source_file: sourceFile,
  };
  row.dedupe_key = buildDedupeKey(row);
  return row;
}

function unescapeXml(s) {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    switch (e.toLowerCase()) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
    }
  });
}

function readZipEntries(fd, size) {
  const tailLen = Math.min(size, 65557);
  const tail = Buffer.alloc(tailLen);
  fs.readSync(fd, tail, 0, tailLen, size - tailLen);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = tail.readUInt16LE(eocd + 10);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error('Zip64 archives are not supported');
  const cd = Buffer.alloc(cdSize);
  fs.readSync(fd, cd, 0, cdSize, cdOffset);
  const entries = new Map();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt zip directory');
    const method = cd.readUInt16LE(p + 10);
    const compSize = cd.readUInt32LE(p + 20);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const localOffset = cd.readUInt32LE(p + 42);
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function openZipEntry(file, fd, entry) {
  const head = Buffer.alloc(30);
  fs.readSync(fd, head, 0, 30, entry.localOffset);
  const start = entry.localOffset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const raw = fs.createReadStream(file, { start, end: start + entry.compSize - 1 });
  if (entry.method === 0) return raw;
  if (entry.method !== 8) throw new Error('Unsupported zip compression ' + entry.method);
  const inflate = createInflateRaw();
  raw.on('error', (e) => inflate.destroy(e));
  return raw.pipe(inflate);
}

async function* textChunks(stream) {
  stream.setEncoding('utf8');
  for await (const chunk of stream) yield chunk;
}

function columnIndex(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}

const SI_RE = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
const T_RE = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
const ROW_RE = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

function textOf(inner) {
  if (!inner) return '';
  let out = '';
  T_RE.lastIndex = 0;
  let m;
  while ((m = T_RE.exec(inner))) out += m[1] ? unescapeXml(m[1]) : '';
  return out;
}

async function loadSharedStrings(file, fd, entries) {
  const entry = entries.get('xl/sharedStrings.xml');
  const strings = [];
  if (!entry) return strings;
  let buf = '';
  for await (const chunk of textChunks(openZipEntry(file, fd, entry))) {
    buf += chunk;
    let last = 0;
    SI_RE.lastIndex = 0;
    let m;
    while ((m = SI_RE.exec(buf))) {
      strings.push(textOf(m[1]));
      last = SI_RE.lastIndex;
    }
    buf = buf.slice(last);
  }
  return strings;
}

function parseRow(inner, strings) {
  const values = [];
  if (!inner) return values;
  CELL_RE.lastIndex = 0;
  let m;
  while ((m = CELL_RE.exec(inner))) {
    const attrs = m[1];
    const body = m[2];
    if (!body) continue;
    const ref = /\br="([A-Z]+)\d+"/.exec(attrs);
    if (!ref) continue;
    const type = /\bt="(\w+)"/.exec(attrs);
    let value;
    if (type && type[1] === 'inlineStr') {
      value = textOf(body);
    } else {
      const v = /<v>([\s\S]*?)<\/v>/.exec(body);
      if (!v) continue;
      value = type && type[1] === 's' ? strings[Number(v[1])] : unescapeXml(v[1]);
    }
    values[columnIndex(ref[1])] = value;
  }
  return values;
}

export const SHEET_BREAK = Symbol('sheet');

export async function* readXlsxRows(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const entries = readZipEntries(fd, size);
    const strings = await loadSharedStrings(file, fd, entries);
    const sheets = [...entries.keys()]
      .map((k) => /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(k))
      .filter(Boolean)
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => m[0]);
    if (!sheets.length) throw new Error('No worksheet found');
    for (const sheetName of sheets) {
      yield SHEET_BREAK;
      let buf = '';
      for await (const chunk of textChunks(openZipEntry(file, fd, entries.get(sheetName)))) {
        buf += chunk;
        let last = 0;
        ROW_RE.lastIndex = 0;
        let m;
        while ((m = ROW_RE.exec(buf))) {
          yield parseRow(m[1], strings);
          last = ROW_RE.lastIndex;
        }
        buf = buf.slice(last);
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

export async function* readCsvRows(file) {
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  let field = '';
  let row = [];
  let quoted = false;
  let pendingQuote = false;
  let first = true;
  for await (let chunk of stream) {
    if (first) {
      first = false;
      if (chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1);
    }
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (pendingQuote) {
        pendingQuote = false;
        if (c === '"') {
          field += '"';
          continue;
        }
        quoted = false;
      }
      if (quoted) {
        if (c === '"') pendingQuote = true;
        else field += c;
      } else if (c === '"' && field === '') {
        quoted = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && chunk[i + 1] === '\n') i++;
        if (field !== '' || row.length) {
          row.push(field);
          yield row;
        }
        field = '';
        row = [];
      } else {
        field += c;
      }
    }
  }
  if (pendingQuote) quoted = false;
  if (field !== '' || row.length) {
    row.push(field);
    yield row;
  }
}

export function readRows(file) {
  return /\.xlsx$/i.test(file) ? readXlsxRows(file) : readCsvRows(file);
}

export async function* readContacts(file, { sourceFile = file, defaultCountry = 'US', onReject = () => {} } = {}) {
  let map = null;
  let skipSheet = false;
  let usable = 0;
  for await (const values of readRows(file)) {
    if (values === SHEET_BREAK) {
      map = null;
      skipSheet = false;
      continue;
    }
    if (skipSheet || !values.length) continue;
    if (!map) {
      map = mapHeaders(values);
      const fields = new Set(map.map(([, f]) => f));
      if (!fields.has('company') && !fields.has('email')) skipSheet = true;
      else usable++;
      continue;
    }
    const contact = toContact(values, map, sourceFile, defaultCountry);
    if (contact) yield contact;
    else onReject(values);
  }
  if (!usable) throw new Error('No sheet has a company or email column');
}

const COLUMNS = [
  'dedupe_key',
  'first_name',
  'last_name',
  'title',
  'company',
  'address',
  'city',
  'state',
  'postal_code',
  'country_code',
  'phone',
  'phone_normalized',
  'email',
  'website',
  'website_host',
  'revenue_band',
  'employee_band',
  'industry',
  'sub_industry',
  'source_file',
];

export async function insertContacts(knex, rows) {
  if (!rows.length) return 0;
  const seen = new Map();
  for (const r of rows) if (!seen.has(r.dedupe_key)) seen.set(r.dedupe_key, r);
  const payload = JSON.stringify([...seen.values()].map((r) => Object.fromEntries(COLUMNS.map((c) => [c, r[c] ?? null]))));
  const defs = COLUMNS.map((c) => `${c} text`).join(', ');
  const result = await knex.raw(
    `INSERT INTO contact_pool (${COLUMNS.join(', ')})
     SELECT ${COLUMNS.join(', ')} FROM jsonb_to_recordset(?::jsonb) AS x(${defs})
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [payload]
  );
  return result.rowCount;
}
