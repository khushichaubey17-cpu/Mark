/**
 * Which foreign companies are worth an email, and which never are.
 *
 * Exclusions first: public bodies, chain outlets and directory pages score
 * beautifully on "digital gaps" and will never sign with a small agency.
 * Then a score, three parts that add to 100:
 *
 *   Reach  35  can we get to the person who decides (graded address, owner)
 *   Need   40  gaps Tanz sells the fix for, read off their own site
 *   Intent 25  money already moving (ads, hiring, funding) and how they answered
 *
 * Plain code on purpose, like the Indian deal score: every point is a fact
 * Sellbird observed, and the reasons travel with the number.
 */

/** Domain endings that are always a public body. Label boundary: "nhs.uk" covers "leedsth.nhs.uk". */
export const PUBLIC_SUFFIXES = [
  'gov', 'mil', 'edu', 'gov.uk', 'nhs.uk', 'nhs.net', 'police.uk', 'parliament.uk', 'ac.uk', 'sch.uk',
  'gc.ca', 'gov.au', 'edu.au', 'govt.nz', 'gov.ie', 'gov.ae', 'gov.sg', 'edu.sg', 'europa.eu', 'gov.in', 'nic.in',
];

/** Franchise and chain head-office domains in the verticals Sellbird searches. */
const CHAIN_DOMAINS = [
  'aspendental.com', 'heartland.com', 'pacificdentalservices.com', 'westerndental.com', 'smilebrands.com',
  'mydentist.co.uk', 'bupa.co.uk', 'bupa.com.au', 'portmandentalcare.com', 'colosseumdental.co.uk',
  'dentalcorp.ca', '123dentist.com', 'idealimage.com', 'laseraway.com', 'athletico.com', 'atipt.com',
  'remax.com', 'kw.com', 'century21.com', 'coldwellbanker.com', 'sothebysrealty.com', 'exprealty.com',
  'compass.com', 'foxtons.co.uk', 'purplebricks.co.uk', 'planetfitness.com', 'anytimefitness.com',
  'puregym.com', 'orangetheory.com', 'f45training.com', 'snapfitness.com', 'marriott.com', 'hilton.com',
  'hyatt.com', 'ihg.com', 'premierinn.com', 'travelodge.co.uk', 'legalzoom.com', 'slatergordon.co.uk',
  'specsavers.co.uk', 'boots.com', 'walgreens.com', 'cvs.com',
];

/** Listing and social sites that sometimes come back as a company's "website". */
const DIRECTORY_DOMAINS = [
  'yelp.com', 'facebook.com', 'instagram.com', 'linkedin.com', 'google.com', 'tripadvisor.com', 'yell.com',
  'checkatrade.com', 'angi.com', 'thumbtack.com', 'houzz.com', 'zocdoc.com', 'healthgrades.com',
  'opentable.com', 'booking.com', 'nextdoor.com', 'linktr.ee', 'treatwell.co.uk', 'fresha.com',
];

// Only brands that never appear inside an independent's name. Place-like
// brands (Hilton Head Dental, Boots Physio) are caught by domain only.
const CHAIN_NAMES = /\b(aspen dental|heartland dental|pacific dental|western dental|smile brands|mydentist|bupa|portman dental|colosseum dental|dentalcorp|123dentist|ideal image|laseraway|athletico|ati physical therapy|re\/?max|keller williams|century 21|coldwell banker|sotheby'?s|exp realty|foxtons|purplebricks|planet fitness|anytime fitness|puregym|gold'?s gym|orangetheory|f45|snap fitness|holiday inn|premier inn|travelodge|starbucks|mcdonald'?s|legalzoom|slater (and|&) gordon|specsavers|walgreens)\b/i;
const PUBLIC_NAMES = /\b(nhs|hospital trust|foundation trust|teaching hospitals?|county council|city council|borough council|district council|police|fire (department|service|rescue)|university|school district|public school|state of|department of|ministry of|government|federal|municipal|city of)\b/i;

/** Website buttons that a team-page scrape can read as a person ("Play Video"). */
const UI_TEXT = new RegExp([
  '^(play|watch) (the )?(video|now|our video)\\b', '^read (more|our)\\b', '^learn (more|about)\\b',
  '^book (now|online|today|an appointment|appointment|a consultation)\\b', '^contact( us| our team)?$',
  '^click (here|to)\\b', '^view (more|all|details|profile|our)\\b', '^meet (the|our) (team|dentists|doctors|lawyers)\\b',
  '^call (us|now|today)\\b', '^schedule (now|online|an?|your)\\b', '^request (an?|your)\\b',
  '^get (started|directions|in touch|a quote)\\b', '^follow us\\b', '^sign (up|in)\\b', '^privacy policy\\b',
  '^our (team|services|story|practice)\\b', '^find (us|out)\\b', '^see (more|all)\\b', '^visit (us|our)\\b',
].join('|'), 'i');

export function isUiTextName(name) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  return Boolean(clean) && UI_TEXT.test(clean);
}

function onDomain(host, list) {
  return list.find((entry) => host === entry || host.endsWith('.' + entry)) || null;
}

/** { code, reason } when the company should never be emailed, else null. */
export function exclusionFor({ domain, name } = {}) {
  const host = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
  const label = String(name || '');
  const suffix = host ? onDomain(host, PUBLIC_SUFFIXES) : null;
  if (suffix) return { code: 'public_body', reason: `Public body (.${suffix})` };
  if (PUBLIC_NAMES.test(label)) return { code: 'public_body', reason: `Public body ("${label.match(PUBLIC_NAMES)[0]}")` };
  const chainDomain = host ? onDomain(host, CHAIN_DOMAINS) : null;
  if (chainDomain) return { code: 'chain', reason: `Chain or franchise (${chainDomain})` };
  if (CHAIN_NAMES.test(label)) return { code: 'chain', reason: `Chain or franchise ("${label.match(CHAIN_NAMES)[0]}")` };
  const directory = host ? onDomain(host, DIRECTORY_DOMAINS) : null;
  if (directory) return { code: 'directory', reason: `A listing page, not their site (${directory})` };
  return null;
}

/** Points per signal Sellbird reads off a company's site. Label is what a rep sees. */
const NEED = {
  NO_ONLINE_BOOKING: [12, 'No online booking'],
  UNCLAIMED_LISTING: [10, 'Unclaimed Google listing'],
  NO_SCHEMA_MARKUP: [6, 'No SEO markup'],
  BLOG_STALE: [5, 'Stale content'],
  BLOCKS_AI_CRAWLERS: [4, 'Hidden from AI search'],
};
const BUDGET = {
  RUNNING_GOOGLE_ADS: [8, 'Runs Google Ads'],
  RUNNING_META_ADS: [6, 'Runs Meta ads'],
  HIRING_ROLE: [8, 'Hiring'],
  FUNDING_ROUND: [6, 'Raised funding'],
  OPEN_ROLES: [3, 'Open roles'],
};
const OWNER_SIGNALS = new Set(['LIKELY_OWNER', 'DECISION_MAKER_TITLE']);
const OWNER_TITLE = /\b(owner|founder|co-?founder|proprietor|principal|managing (partner|director)|president|ceo|practice (owner|manager)|director)\b/i;
const EMAIL_POINTS = { verified: 25, risky: 12, guess: 2 };
const REPLY_POINTS = { interested: 25, accepted_offer: 25, question: 18, objection: 8 };

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/*
 * Sellbird records a signal it checked even when the answer is no:
 * RUNNING_GOOGLE_ADS with 0 means "checked, no ads". Only a value says yes.
 * Export values are the text when there is one, else the number.
 */
function numberOf(sig) {
  if (!sig) return null;
  if (sig.num !== undefined && sig.num !== null) return Number(sig.num);
  return typeof sig.value === 'number' ? sig.value : num(sig.value);
}

export function isOn(sig) {
  if (!sig) return false;
  if (!('value' in sig) && !('num' in sig)) return true; // a bare observation
  const n = numberOf(sig);
  if (n !== null) return n > 0;
  const text = String(sig.text ?? sig.value ?? '').trim().toLowerCase();
  return Boolean(text) && !['0', 'false', 'no', 'none'].includes(text);
}

/** BLOG_STALE carries the newest content date ("newest content 2025-10-16") or its age in days. */
export function staleDays(sig, now = Date.now()) {
  if (!sig) return null;
  const date = String(sig.text ?? sig.value ?? '').match(/(\d{4}-\d{2}-\d{2})/);
  if (date) return Math.floor((now - Date.parse(date[1] + 'T00:00:00Z')) / 86400000);
  return numberOf(sig);
}

const STALE_AFTER_DAYS = 180;

/**
 * company: one company from Sellbird's /api/leados/export (signals with
 * values, contacts with email grades, outbox counts and the latest reply).
 */
export function scoreForeignAccount(company = {}, { now = Date.now() } = {}) {
  const all = new Map((company.signals || []).map((s) => [s.code, s]));
  const stale = staleDays(all.get('BLOG_STALE'), now);
  // Only what was observed as true counts; BLOG_STALE only when it really is old.
  const signals = new Map([...all].filter(([code, s]) => (code === 'BLOG_STALE'
    ? (stale === null ? isOn(s) : stale >= STALE_AFTER_DAYS)
    : ['SITE_PAGE_COUNT', 'REVIEW_RATING', 'MAPS_RANK', 'REVIEW_COUNT'].includes(code) ? true : isOn(s))));
  const people = company.contacts || [];
  const why = [];
  const add = (points, code, label) => { if (points) why.push({ code, label, points }); return points; };

  // Reach
  const best = people.reduce((acc, p) => (EMAIL_POINTS[p.email_status] || 0) > (EMAIL_POINTS[acc] || 0) ? p.email_status : acc, null);
  let reach = 0;
  if (best) reach += add(EMAIL_POINTS[best], 'EMAIL', best === 'verified' ? 'Verified email' : best === 'risky' ? 'Catch-all email' : 'Guessed email');
  const owner = [...OWNER_SIGNALS].some((c) => signals.has(c)) || people.some((p) => p.first_name && OWNER_TITLE.test(p.title || ''));
  if (owner) reach += add(10, 'OWNER', 'Owner named');
  reach = Math.min(35, reach);

  // Need
  let need = 0;
  for (const [code, [points, label]] of Object.entries(NEED)) if (signals.has(code)) need += add(points, code, label);
  const pages = num(signals.get('SITE_PAGE_COUNT')?.value);
  if (pages !== null && pages > 0 && pages <= 8) need += add(5, 'SITE_PAGE_COUNT', 'Thin site');
  const rating = num(signals.get('REVIEW_RATING')?.value);
  if (rating !== null && rating > 0 && rating < 4) need += add(5, 'REVIEW_RATING', `Rated ${rating.toFixed(1)}`);
  const rank = num(signals.get('MAPS_RANK')?.value);
  if (!signals.has('IN_LOCAL_PACK') && rank !== null && rank > 3) need += add(5, 'MAPS_RANK', `Maps rank ${rank}`);
  if (signals.has('INCUMBENT_AGENCY')) need += add(-12, 'INCUMBENT_AGENCY', 'Has an agency');
  need = Math.max(0, Math.min(40, need));

  // Intent
  let intent = 0;
  for (const [code, [points, label]] of Object.entries(BUDGET)) if (signals.has(code)) intent += add(points, code, label);
  const reviews = num(signals.get('REVIEW_COUNT')?.value);
  if (reviews !== null && reviews >= 100) intent += add(5, 'REVIEW_COUNT', `${reviews} reviews`);
  const reply = people.map((p) => p.conversation).filter(Boolean)
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0];
  const sent = people.reduce((n, p) => n + Number(p.outbox?.by_status?.sent || 0), 0);
  if (reply && REPLY_POINTS[reply.intent]) intent += add(REPLY_POINTS[reply.intent], 'REPLY', reply.intent === 'question' ? 'Asked a question' : reply.intent === 'objection' ? 'Objected' : 'Interested');
  else if (sent > 0) intent += add(6, 'SENT', 'Emailed');
  intent = Math.min(25, intent);

  why.sort((a, b) => b.points - a.points);
  return {
    total: reach + need + intent,
    reach,
    need,
    intent,
    why: why.filter((w) => w.points > 0).map((w) => w.label).slice(0, 4),
    against: why.filter((w) => w.points < 0).map((w) => w.label),
  };
}
