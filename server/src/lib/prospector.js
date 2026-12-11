import { exclusionFor } from './foreignQuality.js';

export const REVENUE_BUCKETS = [
  { key: 'under_1m', label: '<$1M', min: 0, value: 2500, fit: 8 },
  { key: '1_10m', label: '$1–10M', min: 1, value: 6000, fit: 24 },
  { key: '10_50m', label: '$10–50M', min: 10, value: 12000, fit: 30 },
  { key: '50_100m', label: '$50–100M', min: 50, value: 18000, fit: 27 },
  { key: '100_250m', label: '$100–250M', min: 100, value: 22000, fit: 20 },
  { key: '250_500m', label: '$250–500M', min: 250, value: 25000, fit: 12 },
  { key: '500m_1b', label: '$500M–1B', min: 500, value: 25000, fit: 6 },
  { key: '1b_plus', label: '$1B+', min: 1000, value: 25000, fit: 3 },
];
export const UNKNOWN_BUCKET = { key: 'unknown', label: 'Unknown', min: null, value: 4000, fit: 10 };
const BUCKET_BY_KEY = new Map([...REVENUE_BUCKETS, UNKNOWN_BUCKET].map((b) => [b.key, b]));

export const DEFAULT_FOCUS = {
  buckets: ['1_10m', '10_50m', '50_100m', '100_250m'],
  excludeIndustries: ['Government', 'Education'],
  industries: [],
};

const LARGE = new Set(['50_100m', '100_250m', '250_500m', '500m_1b', '1b_plus']);

export function bucketInfo(key) {
  return BUCKET_BY_KEY.get(key) || UNKNOWN_BUCKET;
}

const REVENUE_RE = /([0-9]+(?:\.[0-9]+)?)\s*([KMB])?/i;

export function revenueMillions(raw) {
  const m = REVENUE_RE.exec(String(raw ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  const unit = String(m[2] || 'M').toUpperCase();
  return unit === 'B' ? n * 1000 : unit === 'K' ? n / 1000 : n;
}

export function revenueBucket(raw) {
  const v = revenueMillions(raw);
  if (v === null) return UNKNOWN_BUCKET.key;
  let hit = REVENUE_BUCKETS[0];
  for (const b of REVENUE_BUCKETS) if (v >= b.min) hit = b;
  return hit.key;
}

export function revenueBucketSql(column) {
  const v = `(rtrim((r.m)[1], '.')::numeric * CASE upper(coalesce(nullif((r.m)[2], ''), 'M')) WHEN 'B' THEN 1000 WHEN 'K' THEN 0.001 ELSE 1 END)`;
  const cases = [...REVENUE_BUCKETS].reverse().map((b) => `WHEN ${v} >= ${b.min} THEN '${b.key}'`).join(' ');
  return {
    lateral: `CROSS JOIN LATERAL (SELECT regexp_match(${column}, '([0-9]+[.0-9]*)\\s*([KMBkmb]*)') AS m) r`,
    expr: `CASE WHEN r.m IS NULL THEN 'unknown' ${cases} ELSE 'under_1m' END`,
  };
}

export function segmentKey(industry, bucket) {
  return (String(industry || '').trim() || 'Unknown') + '|' + (bucket || UNKNOWN_BUCKET.key);
}

export function parseSegment(segment) {
  const i = String(segment).lastIndexOf('|');
  return { industry: segment.slice(0, i), bucket: segment.slice(i + 1) };
}

const JUNIOR = /\b(assistant|intern|receptionist|student|retired|former|trainee|clerk)\b/i;
const VP = /\b(vice[\s-]+president|vp|svp|evp)\b/i;
const OWNER = /\b(owner|founder|co-?founder|president|ceo|chief executive|principal|proprietor|managing partner)\b/i;
const MARKETING_HEAD = /\b(cmo|chief marketing|chief digital|chief revenue|head of (marketing|digital|growth)|marketing director|director of (marketing|digital|e-?commerce|growth)|digital director)\b/i;
const MARKETING = /\bmarketing\b/i;
const OPS_HEAD = /\b(coo|chief operating|general manager|managing director|executive director|partner)\b/i;
const EXEC = /\b(chief|cfo|cto|cio)\b/i;

export function titleRank(title, { large = false } = {}) {
  const t = String(title || '');
  if (!t.trim()) return 15;
  if (JUNIOR.test(t)) return 0;
  const vp = VP.test(t);
  if (MARKETING_HEAD.test(t) || (vp && MARKETING.test(t))) return large ? 100 : 90;
  if (!vp && OWNER.test(t)) return large ? 85 : 100;
  if (OPS_HEAD.test(t) || (vp && /operations/i.test(t))) return large ? 70 : 80;
  if (vp || EXEC.test(t)) return large ? 60 : 65;
  if (MARKETING.test(t) && /\b(manager|lead)\b/i.test(t)) return large ? 70 : 45;
  if (/\bdirector\b/i.test(t)) return large ? 50 : 55;
  if (/\bmanager\b/i.test(t)) return large ? 25 : 30;
  return 10;
}

function emailHost(email) {
  const at = String(email || '').lastIndexOf('@');
  return at < 0 ? '' : email.slice(at + 1).toLowerCase().replace(/^www\./, '');
}

export function onHost(email, host) {
  const e = emailHost(email);
  const h = String(host || '').toLowerCase();
  return Boolean(e && h && (e === h || e.endsWith('.' + h) || h.endsWith('.' + e)));
}

export function pickDecisionMakers(contacts, { host, bucket } = {}) {
  const large = LARGE.has(bucket);
  const ranked = contacts
    .filter((c) => c.email)
    .map((c) => ({
      ...c,
      rank: titleRank(c.title, { large }),
      onHost: onHost(c.email, host),
      named: Boolean(c.first_name || c.last_name),
    }))
    .filter((c) => c.rank > 0)
    .sort((a, b) => b.rank - a.rank || Number(b.onHost) - Number(a.onHost) || Number(b.named) - Number(a.named));
  const primary = ranked[0] || null;
  const seen = new Set(primary ? [primary.email] : []);
  const backups = [];
  for (const c of ranked.slice(1)) {
    if (backups.length >= 2) break;
    if (c.rank < 45 || seen.has(c.email)) continue;
    seen.add(c.email);
    backups.push(c);
  }
  return { primary, backups };
}

const PAIN_RULES = [
  { key: 'ssl', points: 12, re: /SSL certificate is invalid/i, say: () => 'The SSL certificate is invalid, so browsers show visitors a security warning' },
  { key: 'mobile', points: 12, re: /not mobile responsive|fixed width on a phone/i, say: () => 'The site does not adapt to phones, so mobile visitors get a shrunken desktop page' },
  { key: 'https', points: 10, re: /No HTTPS/i, say: () => 'There is no HTTPS, so browsers mark the site "Not secure"' },
  { key: 'noindex', points: 9, re: /not to index it/i, say: () => 'The site tells Google not to index it, so it cannot appear in search' },
  { key: 'conversion', points: 8, re: /No way to act on the site/i, say: () => 'There is no enquiry form, click-to-call or booking on the homepage' },
  {
    key: 'stale',
    points: 8,
    re: /Copyright still says/i,
    say: (line) => {
      const year = /(19|20)\d\d/.exec(line)?.[0];
      return year ? `The footer still says © ${year}, so the site looks unmaintained` : 'The site has not been updated in years';
    },
  },
  { key: 'tracking', points: 7, re: /No analytics or ad tracking|Universal Analytics/i, say: () => 'No working analytics or ad tracking, so there is no way to see where customers come from' },
  {
    key: 'tech',
    points: 6,
    re: /outdated technology/i,
    say: (line) => {
      const what = line.split(':').slice(1).join(':').trim();
      return what ? `It is built on outdated technology (${what})` : 'It is built on outdated technology';
    },
  },
  { key: 'thin', points: 6, re: /Almost no content/i, say: () => 'The homepage has almost no content for visitors or Google' },
  {
    key: 'speed',
    points: 5,
    re: /took [\d.]+s to respond/i,
    say: (line) => {
      const secs = /([\d.]+)s to respond/.exec(line)?.[1];
      return secs ? `The homepage took ${secs} seconds to load` : 'The homepage is slow to load';
    },
  },
  { key: 'seo', points: 3, re: /No meta description|Page title is just|No page title/i, say: () => 'Search results show no proper description or title for the company' },
];
const PAIN_CAP = 35;

function mappedFindings(signals) {
  const findings = [];
  const used = new Set();
  for (const raw of signals) {
    const rule = PAIN_RULES.find((r) => r.re.test(raw));
    if (!rule || used.has(rule.key)) continue;
    used.add(rule.key);
    findings.push({ key: rule.key, points: rule.points, line: rule.say(raw), raw });
  }
  return findings.sort((a, b) => b.points - a.points);
}

const PLACEHOLDER_LINE = /coming soon|under construction|parked|for sale|default|placeholder|template|lorem|maintenance/i;

export function readAudit(result) {
  const status = result?.website_status || 'unknown';
  const audit = result?.website_audit || {};
  const signals = Array.isArray(audit.signals) ? audit.signals : [];
  if (audit.closedNotice) return { verdict: 'dead', reason: 'The site says the business has closed', pain: 0, alive: 0, findings: [] };
  if (status === 'broken' || status === 'none' || status === 'unknown') {
    return { verdict: 'dead', reason: signals[0] || audit.reason || 'The website does not load', pain: 0, alive: 0, findings: [] };
  }
  if (status === 'parked') return { verdict: 'dead', reason: 'The domain is parked or for sale', pain: 0, alive: 0, findings: [] };
  if (status === 'protected') return { verdict: 'blocked', reason: 'The site blocks automated checks', pain: 0, alive: 0, findings: [] };
  if (status === 'social_only') {
    const line = signals[0] || 'Their website link goes to a social page - they own no site of their own';
    return { verdict: 'pain', pain: 30, alive: 5, findings: [{ key: 'social', points: 30, line, raw: line }] };
  }
  const findings = mappedFindings(signals);
  if (status === 'placeholder') {
    const raw = audit.placeholderReason || signals.find((l) => PLACEHOLDER_LINE.test(l)) || null;
    const line = raw || 'The homepage shows almost no text to visitors or Google';
    const rest = findings.filter((f) => f.key !== 'thin');
    const pain = Math.min(PAIN_CAP, 22 + rest.reduce((n, f) => n + f.points, 0));
    return { verdict: 'pain', pain, alive: 5, findings: [{ key: 'placeholder', points: 22, line, raw: raw || 'placeholder' }, ...rest] };
  }
  const pain = Math.min(PAIN_CAP, findings.reduce((n, f) => n + f.points, 0));
  return {
    verdict: pain > 0 ? 'pain' : 'clean',
    reason: pain > 0 ? null : 'The website is in good shape',
    pain,
    alive: findings.some((f) => f.key === 'stale') ? 6 : 10,
    findings,
  };
}

export function reachScore({ primary, backups = [] }) {
  if (!primary) return 0;
  let n = Math.round((primary.rank / 100) * 12);
  if (primary.onHost) n += 5;
  if (primary.named) n += 1;
  if (backups.length) n += 2;
  return Math.min(20, n);
}

export const MIN_PAIN = 12;

export function scoreProspect({ bucket, read, people }) {
  const b = bucketInfo(bucket);
  const fit = b.fit;
  const pain = read.pain;
  const reach = reachScore(people);
  const raw = fit + pain + reach + read.alive;
  const total = Math.round((raw * 100) / 95);
  return { fit, pain, reach, alive: read.alive, total, value: b.value };
}

export function verdictFor({ read, people, score, minScore, exclusion }) {
  if (exclusion) return { status: 'excluded', reason: exclusion.reason };
  if (read.verdict === 'dead') return { status: 'dead', reason: read.reason };
  if (read.verdict === 'blocked') return { status: 'rejected', reason: read.reason };
  if (!people.primary) return { status: 'rejected', reason: 'No one on file to email' };
  if (read.pain < MIN_PAIN) return { status: 'rejected', reason: read.reason || 'Too little wrong with the site to pitch' };
  if (score.total < minScore) return { status: 'rejected', reason: `Scored ${score.total}, below ${minScore}` };
  return { status: 'qualified', reason: null };
}

export function excludeCompany({ host, company }) {
  return exclusionFor({ domain: host, name: company });
}

const SERVICE_PHRASE = {
  'New website build': 'new websites',
  'Mobile-first website rebuild': 'mobile-first website rebuilds',
  'Conversion and tracking setup': 'conversion and tracking setups',
  'Website refresh and SEO fixes': 'website refreshes and SEO fixes',
};

export function servicePhrase(service) {
  return SERVICE_PHRASE[service] || String(service || 'website work').toLowerCase();
}

export function recommendedService(findings) {
  const keys = new Set(findings.map((f) => f.key));
  if (keys.has('social') || keys.has('placeholder') || keys.has('thin')) return 'New website build';
  if (keys.has('mobile') || keys.has('ssl') || keys.has('https') || keys.has('tech') || keys.has('stale')) return 'Mobile-first website rebuild';
  if (keys.has('tracking') || keys.has('conversion')) return 'Conversion and tracking setup';
  return 'Website refresh and SEO fixes';
}

function gamma(shape, rng) {
  if (shape < 1) return gamma(shape + 1, rng) * Math.pow(rng(), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x;
    let v;
    do {
      const u1 = rng() || 1e-12;
      const u2 = rng();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng() || 1e-12;
    if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

export function sampleBeta(a, b, rng = Math.random) {
  const x = gamma(a, rng);
  const y = gamma(b, rng);
  return x / (x + y);
}

export function passesFocus({ industry, bucket }, focus = DEFAULT_FOCUS) {
  const f = { ...DEFAULT_FOCUS, ...(focus || {}) };
  if (f.buckets?.length && !f.buckets.includes(bucket)) return false;
  if (f.industries?.length && !f.industries.includes(industry)) return false;
  if (f.excludeIndustries?.includes(industry)) return false;
  return true;
}

export const REPLY_PRIOR = { wins: 0.5, contacted: 10 };

export function segmentOdds(s) {
  const audited = Number(s.audited) || 0;
  const qualified = Number(s.qualified) || 0;
  const contacted = Number(s.contacted) || 0;
  const won = Number(s.won) || 0;
  return {
    qualifyRate: (1 + qualified) / (2 + audited),
    replyRate: (REPLY_PRIOR.wins + won) / (REPLY_PRIOR.contacted + contacted),
    value: bucketInfo(s.bucket).value,
  };
}

export function chooseSegment(segments, { focus, rng = Math.random } = {}) {
  let best = null;
  for (const s of segments) {
    if (!(Number(s.remaining) > 0)) continue;
    if (!passesFocus(s, focus)) continue;
    const audited = Number(s.audited) || 0;
    const qualified = Number(s.qualified) || 0;
    const q = sampleBeta(1 + qualified, 1 + Math.max(0, audited - qualified), rng);
    const { replyRate, value } = segmentOdds(s);
    const ev = q * replyRate * value;
    if (!best || ev > best.ev) best = { ...s, ev };
  }
  return best;
}

export const PITCH_SCHEMA = {
  type: 'OBJECT',
  required: ['subject', 'body'],
  properties: {
    subject: { type: 'STRING', description: 'Subject line, 3 to 7 words, plain, no clickbait, no emoji' },
    body: { type: 'STRING', description: 'Plain-text email body, greeting to sign-off, under 120 words' },
  },
};

export function pitchPrompt({ company, host, firstName, title, industry, city, state, findings, sender, service }) {
  const system = [
    `You write first-touch cold emails for ${sender.company}, a small web and growth agency that rebuilds websites for US companies.`,
    'Rules:',
    '- Use only the observations given. Never invent numbers, results, clients or facts about the company.',
    '- Open with the most concrete observation, in your own words, as something you noticed on their website.',
    '- Say in one sentence what it likely costs them, without statistics.',
    '- One soft call to action: offer to send a short video walkthrough of what you would fix first. No meeting request.',
    '- Under 110 words. Plain text. No links, no URLs, no domain names, no email addresses, no phone numbers, no bullet points.',
    '- Refer to their site as "your website". Greet them by first name when given, else "Hi there".',
    `- Sign off with "${sender.name}" on its own line. No compliance footer, it is added later.`,
    'Return JSON with subject and body.',
  ].join('\n');
  const user = [
    `Company: ${company}`,
    firstName ? `Recipient first name: ${firstName}` : 'Recipient first name: unknown',
    title ? `Recipient title: ${title}` : null,
    industry ? `Industry: ${industry}` : null,
    city || state ? `Location: ${[city, state].filter(Boolean).join(', ')}` : null,
    `What we would offer: ${service}`,
    'Observations from a check of their website today:',
    ...findings.slice(0, 4).map((f) => '- ' + f.line),
  ].filter(Boolean).join('\n');
  return { system, user };
}

export function fallbackPitch({ company, firstName, findings, sender, service }) {
  const lines = findings.slice(0, 3).map((f) => '- ' + f.line);
  const subject = `A few fixes for ${company}`.slice(0, 80);
  const body = [
    `Hi ${firstName || 'there'},`,
    '',
    'I was looking at your website and a few things stood out:',
    ...lines,
    '',
    'Each of these quietly costs enquiries from people who were already looking for you.',
    `We build ${servicePhrase(service)} for US companies, and I can send a short video walkthrough of what I would fix first. Want me to?`,
    '',
    sender.name,
  ].join('\n');
  return { subject, body };
}

const PLACEHOLDER_RE = /\{\{(email|phone)\}\}/;

export function cleanPitch(data, { host }) {
  const subject = String(data?.subject || '').replace(/\{\{link\}\}/g, host).replace(/\s+/g, ' ').trim();
  const body = String(data?.body || '').replace(/\{\{link\}\}/g, 'your website').trim();
  if (!subject || !body || PLACEHOLDER_RE.test(subject + body)) return null;
  if (body.split(/\s+/).length > 160) return null;
  return { subject: subject.slice(0, 120), body };
}

export function firstNameOf(contact) {
  const n = String(contact?.first_name || '').trim();
  if (!n || n.length < 2 || /[^\p{L}' -]/u.test(n)) return null;
  return n[0].toUpperCase() + n.slice(1).toLowerCase();
}
