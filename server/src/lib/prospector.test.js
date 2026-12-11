import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  revenueBucket,
  titleRank,
  pickDecisionMakers,
  readAudit,
  scoreProspect,
  verdictFor,
  chooseSegment,
  passesFocus,
  sampleBeta,
  cleanPitch,
  fallbackPitch,
  firstNameOf,
  segmentKey,
  parseSegment,
  excludeCompany,
  recommendedService,
} from './prospector.js';

function seeded(seed = 7) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s + 0.5) / 4294967296;
  };
}

test('revenue bands from the real list land in the right bucket', () => {
  const cases = {
    '> $1B': '1b_plus',
    '$0 - 1M': 'under_1m',
    '$0 - $1M': 'under_1m',
    '$1 - $10M': '1_10m',
    '$10 - 50M': '10_50m',
    '$50 - $100M': '50_100m',
    '$100 - 250M': '100_250m',
    '$250 - $500M': '250_500m',
    '$500M - 1B': '500m_1b',
    '': 'unknown',
    '0': 'under_1m',
  };
  for (const [raw, key] of Object.entries(cases)) assert.equal(revenueBucket(raw), key, raw);
});

test('owners lead at small firms, marketing heads at large ones, juniors never', () => {
  assert.equal(titleRank('Owner'), 100);
  assert.equal(titleRank('President'), 100);
  assert.ok(titleRank('Vice President') < titleRank('President'));
  assert.ok(titleRank('Vice President Marketing', { large: true }) > titleRank('Chief Executive Officer', { large: true }));
  assert.ok(titleRank('Chief Executive Officer') > titleRank('Marketing Manager'));
  assert.equal(titleRank('Executive Assistant to the CEO'), 0);
  assert.ok(titleRank('Chief Operating Officer') > titleRank('Director'));
});

test('picks the best-titled person with a company email, plus backups', () => {
  const people = [
    { first_name: 'Ann', title: 'Marketing Coordinator', email: 'ann@acme.com' },
    { first_name: 'Bob', title: 'Owner', email: 'bob@gmail.com' },
    { first_name: 'Cy', title: 'Owner', email: 'cy@acme.com' },
    { first_name: 'Di', title: 'Marketing Director', email: 'di@acme.com' },
    { first_name: 'Ed', title: 'Receptionist', email: 'ed@acme.com' },
    { first_name: 'Fy', title: 'President', email: null },
  ];
  const { primary, backups } = pickDecisionMakers(people, { host: 'acme.com', bucket: '1_10m' });
  assert.equal(primary.email, 'cy@acme.com');
  assert.deepEqual(backups.map((b) => b.email), ['bob@gmail.com', 'di@acme.com']);
});

test('audit verdicts: dead, blocked, social, clean and pain', () => {
  assert.equal(readAudit({ website_status: 'broken', website_audit: { signals: ['DNS fails'] } }).verdict, 'dead');
  assert.equal(readAudit({ website_status: 'parked', website_audit: {} }).verdict, 'dead');
  assert.equal(readAudit({ website_status: 'ok', website_audit: { closedNotice: true, signals: [] } }).verdict, 'dead');
  assert.equal(readAudit({ website_status: 'protected', website_audit: {} }).verdict, 'blocked');
  assert.equal(readAudit({ website_status: 'social_only', website_audit: { signals: ['x'] } }).pain, 30);
  const clean = readAudit({ website_status: 'ok', website_audit: { signals: ['No WhatsApp or chat button - every enquiry has to be a phone call'] } });
  assert.equal(clean.verdict, 'clean');
  const pain = readAudit({
    website_status: 'ok',
    website_audit: {
      signals: [
        'No HTTPS - browsers mark the site "Not secure"',
        'No viewport tag - the site is not mobile responsive',
        'Copyright still says 2016 - nobody has touched the site in years',
        'No analytics or ad tracking installed - they cannot see where a single customer comes from',
        'No meta description - Google has nothing to show under their name',
      ],
    },
  });
  assert.equal(pain.verdict, 'pain');
  assert.equal(pain.pain, 35);
  assert.equal(pain.alive, 6);
  assert.deepEqual(pain.findings.map((f) => f.key), ['mobile', 'https', 'stale', 'tracking', 'seo']);
});

test('score and verdict gate on pain, people and the minimum', () => {
  const people = pickDecisionMakers([{ first_name: 'Cy', title: 'Owner', email: 'cy@acme.com' }], { host: 'acme.com', bucket: '10_50m' });
  const read = { verdict: 'pain', pain: 30, alive: 10, findings: [{ key: 'mobile', points: 12, line: 'x' }] };
  const score = scoreProspect({ bucket: '10_50m', read, people });
  assert.ok(score.total >= 80 && score.total <= 100, String(score.total));
  assert.equal(verdictFor({ read, people, score, minScore: 62 }).status, 'qualified');
  assert.equal(verdictFor({ read, people, score, minScore: 99 }).status, 'rejected');
  assert.equal(verdictFor({ read: { ...read, pain: 5 }, people, score, minScore: 10 }).status, 'rejected');
  assert.equal(verdictFor({ read, people: { primary: null, backups: [] }, score, minScore: 10 }).status, 'rejected');
  assert.equal(verdictFor({ read, people, score, minScore: 10, exclusion: { reason: 'chain' } }).status, 'excluded');
});

test('public bodies and chains are excluded before anything is fetched', () => {
  assert.ok(excludeCompany({ host: 'springfield-sd.org', company: 'Springfield School District' }));
  assert.ok(excludeCompany({ host: 'starbucks.com', company: 'Starbucks' }));
  assert.equal(excludeCompany({ host: 'acmeroofing.com', company: 'Acme Roofing' }), null);
});

test('segment keys round-trip, focus filters', () => {
  const key = segmentKey('Real Estate & Construction', '10_50m');
  assert.deepEqual(parseSegment(key), { industry: 'Real Estate & Construction', bucket: '10_50m' });
  assert.equal(passesFocus({ industry: 'Government', bucket: '10_50m' }), false);
  assert.equal(passesFocus({ industry: 'Retail', bucket: '1b_plus' }), false);
  assert.equal(passesFocus({ industry: 'Retail', bucket: '1b_plus' }, { buckets: [] }), true);
});

test('the agent learns: a segment that keeps qualifying wins most draws', () => {
  const segments = [
    { segment: 'A|10_50m', industry: 'A', bucket: '10_50m', remaining: 500, audited: 200, qualified: 80, contacted: 0, won: 0 },
    { segment: 'B|10_50m', industry: 'B', bucket: '10_50m', remaining: 500, audited: 200, qualified: 4, contacted: 0, won: 0 },
    { segment: 'C|10_50m', industry: 'C', bucket: '10_50m', remaining: 0, audited: 0, qualified: 0, contacted: 0, won: 0 },
  ];
  const rng = seeded(11);
  const wins = { A: 0, B: 0, C: 0 };
  for (let i = 0; i < 200; i++) wins[chooseSegment(segments, { rng }).industry]++;
  assert.ok(wins.A > 190, JSON.stringify(wins));
  assert.equal(wins.C, 0);
});

test('replies outweigh raw qualify rate once they arrive', () => {
  const segments = [
    { segment: 'A|10_50m', industry: 'A', bucket: '10_50m', remaining: 500, audited: 300, qualified: 120, contacted: 60, won: 0 },
    { segment: 'B|10_50m', industry: 'B', bucket: '10_50m', remaining: 500, audited: 300, qualified: 60, contacted: 30, won: 6 },
  ];
  const rng = seeded(3);
  let b = 0;
  for (let i = 0; i < 200; i++) if (chooseSegment(segments, { rng }).industry === 'B') b++;
  assert.ok(b > 180, String(b));
});

test('beta samples stay in range', () => {
  const rng = seeded(5);
  for (let i = 0; i < 500; i++) {
    const x = sampleBeta(0.7 + (i % 5), 1 + (i % 3), rng);
    assert.ok(x > 0 && x < 1);
  }
});

test('pitch cleanup restores links and rejects leaked placeholders', () => {
  assert.deepEqual(cleanPitch({ subject: 'About {{link}}', body: 'Hi Cy,\nI saw {{link}}.' }, { host: 'acme.com' }), {
    subject: 'About acme.com',
    body: 'Hi Cy,\nI saw your website.',
  });
  assert.equal(cleanPitch({ subject: 'x', body: 'call {{phone}}' }, { host: 'acme.com' }), null);
  assert.equal(cleanPitch({ subject: '', body: 'x' }, { host: 'acme.com' }), null);
});

test('fallback pitch lists real findings and signs off', () => {
  const p = fallbackPitch({
    company: 'Acme',
    firstName: 'Cy',
    findings: [{ line: 'No HTTPS - browsers mark the site "Not secure"' }],
    sender: { company: 'Tanz Corp', name: 'Rohan' },
    service: recommendedService([{ key: 'https' }]),
  });
  assert.match(p.body, /^Hi Cy,/);
  assert.match(p.body, /No HTTPS/);
  assert.match(p.body, /Rohan$/);
});

test('first names are tidied or dropped', () => {
  assert.equal(firstNameOf({ first_name: 'bRAD' }), 'Brad');
  assert.equal(firstNameOf({ first_name: 'J' }), null);
  assert.equal(firstNameOf({ first_name: 'info@x' }), null);
});

test('findings are phrased for a US reader, with the details kept', () => {
  const read = readAudit({
    website_status: 'ok',
    website_audit: {
      signals: [
        'No way to act on the site - no enquiry form, WhatsApp button, click-to-call or booking',
        'Copyright still says 2005 - nobody has touched the site in years',
        'The homepage took 7.4s to respond',
        'Built on outdated technology: fixed-width table layout',
      ],
    },
  });
  const lines = read.findings.map((f) => f.line).join('\n');
  assert.doesNotMatch(lines, /WhatsApp/);
  assert.match(lines, /© 2005/);
  assert.match(lines, /7\.4 seconds/);
  assert.match(lines, /fixed-width table layout/);
  assert.ok(read.findings.every((f) => f.raw));
});

test('a thin placeholder page leads with what a visitor sees, then the rest', () => {
  const read = readAudit({
    website_status: 'placeholder',
    website_audit: { signals: ['No way to act on the site - no enquiry form, WhatsApp button, click-to-call or booking', 'Almost no content on the page'] },
  });
  assert.equal(read.findings[0].key, 'placeholder');
  assert.match(read.findings[0].line, /almost no text/);
  assert.deepEqual(read.findings.slice(1).map((f) => f.key), ['conversion']);
  assert.equal(read.pain, 30);
});
