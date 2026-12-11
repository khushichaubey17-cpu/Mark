import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';
import { sellbird, sellbirdConfig, sellbirdConfigured } from '../lib/sellbird.js';
import { normalizeDomain, setAccountWarmth, upsertAccount } from './leadGraph.js';
import { exclusionFor, isUiTextName, scoreForeignAccount } from '../lib/foreignQuality.js';

/**
 * Sellbird runs the email side of foreign deals: it finds companies abroad,
 * finds who decides, verifies addresses, drafts and sends (after approval)
 * and reads replies. LeadOS keeps the accounts. This module moves data both
 * ways through the bridge extension (integrations/sellbird/bridge).
 *
 * An account linked to Sellbird carries metadata.sellbird. LeadOS's own
 * sender refuses those accounts, so no one is emailed from both.
 */

const PAGE = 200;
const MAX_PAGES = 25;
const WARMTH_ORDER = ['Cold', 'PreWarm', 'Warm', 'Engaged', 'Opportunity'];
const EMAIL_RANK = { verified: 3, risky: 2, guess: 1, invalid: 0 };
const POSITIVE_INTENTS = new Set(['interested', 'accepted_offer']);
const POSITIVE_STAGES = new Set(['engaged', 'negotiating', 'closing', 'closed_won', 'meeting_booked']);
const DOMESTIC = new Set(['india', 'in', 'ind']);

const US_STATES = new Set(('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY '
  + 'NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' '));
const COUNTRIES = [
  ['United States', /\b(united states|usa|u\.s\.a?\.?)\b/i],
  ['Canada', /\b(canada|ontario|quebec|british columbia|alberta|toronto|vancouver|montreal|calgary|ottawa|edmonton)\b/i],
  ['United Kingdom', /\b(united kingdom|uk|england|scotland|wales|northern ireland|london|manchester|birmingham|leeds|glasgow|edinburgh|bristol|liverpool)\b/i],
  ['Australia', /\b(australia|sydney|melbourne|brisbane|perth|adelaide)\b/i],
  ['New Zealand', /\b(new zealand|auckland|wellington|christchurch)\b/i],
  ['Ireland', /\b(ireland|dublin|cork|galway)\b/i],
  ['United Arab Emirates', /\b(united arab emirates|uae|dubai|abu dhabi|sharjah)\b/i],
  ['Singapore', /\bsingapore\b/i],
  ['Germany', /\b(germany|deutschland|berlin|munich|hamburg|frankfurt)\b/i],
  ['India', /\b(india|mumbai|pune|delhi|bengaluru|bangalore|hyderabad|chennai)\b/i],
];
const US_STATE_NAMES = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\b/i;

const TLD_COUNTRY = [
  [/\.(co\.)?uk$/, 'United Kingdom'], [/\.ca$/, 'Canada'], [/\.(com\.)?au$/, 'Australia'],
  [/\.(co\.)?nz$/, 'New Zealand'], [/\.ie$/, 'Ireland'], [/\.ae$/, 'United Arab Emirates'],
  [/\.(com\.)?sg$/, 'Singapore'], [/\.de$/, 'Germany'], [/\.(co\.)?in$/, 'India'], [/\.us$/, 'United States'],
];

/** A country-code domain says where the business is when its address doesn't. */
export function countryFromDomain(domain) {
  const d = String(domain || '').trim().toLowerCase();
  for (const [pattern, country] of TLD_COUNTRY) if (pattern.test(d)) return country;
  return null;
}

const CALLING_CODES = [
  ['+353', 'Ireland'], ['+971', 'United Arab Emirates'], ['+44', 'United Kingdom'], ['+61', 'Australia'],
  ['+64', 'New Zealand'], ['+65', 'Singapore'], ['+49', 'Germany'], ['+91', 'India'], ['+1', 'United States'],
];

/**
 * A phone number says where a business is when its town doesn't
 * ("Cedar Park"). +1 is shared with Canada: a Canadian place name is
 * matched before this. National formats only where unambiguous.
 */
export function countryFromPhone(phone) {
  const raw = String(phone || '').trim();
  const compact = raw.replace(/[^\d+]/g, '');
  if (!compact) return null;
  if (compact.startsWith('+')) return (CALLING_CODES.find(([code]) => compact.startsWith(code)) || [])[1] || null;
  if (/^\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/.test(raw)) return 'United States';
  if (/^0[1237]\d{9}$/.test(compact)) return 'United Kingdom';
  return null;
}

/** "Austin, TX" -> United States. Unknown places keep the fallback. */
export function countryFromLocation(location, fallback = process.env.SELLBIRD_DEFAULT_COUNTRY || 'International') {
  const text = String(location || '').trim();
  if (!text) return fallback;
  const tail = text.split(',').map((s) => s.trim()).filter(Boolean);
  const last = tail[tail.length - 1] || '';
  const stateCode = last.split(/\s+/)[0];
  if (US_STATES.has(stateCode.toUpperCase()) && stateCode === stateCode.toUpperCase() && stateCode.length === 2) return 'United States';
  for (const [country, pattern] of COUNTRIES) if (pattern.test(text)) return country;
  if (US_STATE_NAMES.test(text)) return 'United States';
  return fallback;
}

export function isForeign(country) {
  return !DOMESTIC.has(String(country || '').trim().toLowerCase());
}

function parseMeta(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return {}; }
  }
  return value;
}

/** One Sellbird company, reduced to what an account needs to show. */
export function summarizeCompany(company) {
  const people = company.contacts || [];
  const outbox = {};
  const statuses = {};
  let lastSent = null;
  let reply = null;
  let best = null;
  for (const p of people) {
    for (const [status, n] of Object.entries(p.outbox?.by_status || {})) outbox[status] = (outbox[status] || 0) + Number(n || 0);
    const sentAt = p.outbox?.last_sent_at;
    if (sentAt && (!lastSent || sentAt > lastSent)) lastSent = sentAt;
    if (p.conversation && (!reply || String(p.conversation.updated_at || '') >= String(reply.updated_at || ''))) reply = p.conversation;
    if (p.email && (EMAIL_RANK[p.email_status] ?? -1) > (EMAIL_RANK[best] ?? -1)) best = p.email_status;
    statuses[p.status || 'new'] = (statuses[p.status || 'new'] || 0) + 1;
  }
  return {
    company_id: company.id,
    people: people.length,
    best_email: best,
    statuses,
    outbox,
    sent: outbox.sent || 0,
    waiting: (outbox.pending_review || 0),
    last_sent_at: lastSent,
    reply_stage: reply?.stage || null,
    reply_intent: reply?.intent || null,
    opted_out: Boolean(statuses.opted_out),
    signals: (company.signals || []).map((s) => s.code).filter(Boolean).slice(0, 12),
  };
}

/** Where the account should be now. Never backwards, never out of Suppressed. */
export function nextWarmth(current, summary) {
  if (current === 'Suppressed') return current;
  if (summary.opted_out && !summary.reply_intent?.match(/interested|accepted/)) return 'Suppressed';
  let target = null;
  if (POSITIVE_INTENTS.has(summary.reply_intent) || POSITIVE_STAGES.has(summary.reply_stage)) target = 'Opportunity';
  else if (summary.sent > 0) target = 'Engaged';
  if (!target) return current;
  const at = WARMTH_ORDER.indexOf(current);
  return WARMTH_ORDER.indexOf(target) > at ? target : current;
}

async function defaultTenantId() {
  if (process.env.SELLBIRD_TENANT_ID) return process.env.SELLBIRD_TENANT_ID;
  const tenant = await knex('tenants').orderBy('created_at').first();
  return tenant?.id || null;
}

async function upsertContacts(accountId, people) {
  let added = 0;
  for (const p of people) {
    const email = String(p.email || '').trim().toLowerCase();
    if (!email) continue;
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || null;
    if (isUiTextName(name)) continue;
    const verification = ['verified', 'risky', 'guess', 'invalid'].includes(p.email_status) ? p.email_status : 'unverified';
    const existing = await knex('contacts').where({ account_id: accountId, work_email: email }).first();
    if (existing) {
      await knex('contacts').where('id', existing.id).update({
        verification_status: verification,
        name: existing.name || name,
        role: existing.role || p.title || null,
        do_not_contact: existing.do_not_contact || p.status === 'opted_out',
      });
      continue;
    }
    await knex('contacts').insert({
      id: uid('ct_'),
      account_id: accountId,
      name,
      role: p.title || null,
      work_email: email,
      contact_channel: 'email',
      verification_status: verification,
      source_id: null,
      jurisdiction: 'INTL',
      do_not_contact: p.status === 'opted_out',
      created_at: knex.fn.now(),
    });
    added += 1;
  }
  return added;
}

/** Pull every company Sellbird holds into LeadOS accounts. Idempotent. */
export async function syncFromSellbird({ tenantId = null, env = process.env } = {}) {
  const tenant = tenantId || await defaultTenantId();
  const totals = { companies: 0, created: 0, updated: 0, contacts: 0, warmed: 0, noWebsite: 0, excluded: 0, foundByBoth: 0 };
  const toExclude = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await sellbird.get(`/api/leados/export?limit=${PAGE}&offset=${page * PAGE}`, { env, timeoutMs: 60000 });
    const companies = data.companies || [];
    for (const company of companies) {
      totals.companies += 1;
      const summary = { ...summarizeCompany(company), synced_at: new Date().toISOString() };
      const ref = String(company.external_id || '').startsWith('leados:') ? company.external_id.slice(7) : null;
      let account = ref ? await knex('accounts').where('id', ref).first() : null;

      if (account) {
        const meta = parseMeta(account.metadata);
        await knex('accounts').where('id', account.id).update({
          metadata: JSON.stringify({ ...meta, found_by: meta.found_by || ['leados'], sellbird: { ...(meta.sellbird || {}), ...summary } }),
          updated_at: knex.fn.now(),
        });
        totals.updated += 1;
      } else {
        // Without a website there is no address to email: Sellbird keeps it, LeadOS skips it.
        if (!company.domain) { totals.noWebsite += 1; continue; }
        const fromPlace = countryFromLocation(company.location, null);
        const country = fromPlace || countryFromPhone(company.phone) || countryFromDomain(company.domain) || countryFromLocation('', undefined);
        const prior = await knex('accounts').where('domain', normalizeDomain(company.domain)).first();
        const priorMeta = parseMeta(prior?.metadata);
        const result = await upsertAccount({
          canonicalName: company.name || company.domain,
          domain: company.domain,
          country,
          sector: company.industry || 'Local business',
          whyCompany: company.description || null,
          metadata: prior ? {
            sellbird: { ...(priorMeta.sellbird || {}), ...summary },
            location: priorMeta.location || company.location || null,
            phone: priorMeta.phone || company.phone || null,
            website: priorMeta.website || company.website || null,
            found_by: [...new Set([...(priorMeta.found_by || [priorMeta.discovered_by === 'sellbird' ? 'sellbird' : 'leados']), 'sellbird'])],
          } : {
            sellbird: summary,
            location: company.location || null,
            phone: company.phone || null,
            website: company.website || null,
            discovered_by: 'sellbird',
            found_by: ['sellbird'],
          },
          tenantId: tenant,
        });
        account = result.account;
        totals[result.created ? 'created' : 'updated'] += 1;
        const foundBy = parseMeta((await knex('accounts').where('id', account.id).first())?.metadata).found_by || [];
        if (foundBy.includes('leados') && foundBy.includes('sellbird')) totals.foundByBoth += 1;
      }

      totals.contacts += await upsertContacts(account.id, company.contacts || []);
      const target = nextWarmth(account.warmth_state || 'Cold', summary);
      if (target !== (account.warmth_state || 'Cold')) {
        await setAccountWarmth(account.id, target, `Sellbird: ${summary.reply_intent || (summary.sent ? 'emailed' : 'update')}`);
        totals.warmed += 1;
      }

      const graded = await gradeAccount(account.id, company);
      if (graded.newlyExcluded) toExclude.push(graded.domain);
      if (graded.excluded) totals.excluded += 1;
    }
    if (companies.length < PAGE) break;
  }
  // Sellbird never emails, reads or spends a credit on what LeadOS ruled out.
  if (toExclude.length) {
    await sellbird.post('/api/leados/exclude', { domains: toExclude }, { env, timeoutMs: 60000 });
  }
  return { ...totals, newlyExcluded: toExclude.length, syncedAt: new Date().toISOString() };
}

/**
 * Score one synced account and apply the exclusion rules, unless a person
 * restored it (metadata.exclusion_override). Also fills a country that was
 * unknown when the account was created, from its domain.
 */
async function gradeAccount(accountId, company) {
  const account = await knex('accounts').where('id', accountId).first();
  const meta = parseMeta(account.metadata);
  const score = scoreForeignAccount(company);
  const rule = meta.exclusion_override ? null : exclusionFor({ domain: account.domain, name: account.canonical_name });
  const updates = {
    fit_score: score.reach,
    pain_score: score.need,
    intent_score: score.intent,
    total_score: score.total,
    updated_at: knex.fn.now(),
  };
  const nextMeta = { ...meta, sellbird: { ...(meta.sellbird || {}), score } };
  const alreadyExcluded = Boolean(meta.excluded);
  if (rule && !alreadyExcluded) {
    nextMeta.excluded = { ...rule, at: new Date().toISOString() };
    updates.status = 'rejected';
  }
  const fallback = countryFromLocation('', undefined);
  if (account.country === fallback) {
    const better = countryFromPhone(company.phone) || countryFromDomain(account.domain);
    if (better) updates.country = better;
  }
  updates.metadata = JSON.stringify(nextMeta);
  await knex('accounts').where('id', accountId).update(updates);
  return {
    domain: account.domain,
    excluded: Boolean(rule || alreadyExcluded),
    newlyExcluded: Boolean(rule && !alreadyExcluded),
  };
}

/** A person rules a company out by hand. Sticks, and reaches Sellbird. */
export async function excludeAccount({ accountId, reason = 'Not a fit', env = process.env }) {
  const account = await knex('accounts').where('id', accountId).first();
  if (!account) throw new HttpError(404, 'Account not found');
  const meta = parseMeta(account.metadata);
  const excluded = { code: 'manual', reason: String(reason || 'Not a fit').slice(0, 200), at: new Date().toISOString() };
  await knex('accounts').where('id', accountId).update({
    status: 'rejected',
    metadata: JSON.stringify({ ...meta, excluded, exclusion_override: false }),
    updated_at: knex.fn.now(),
  });
  if (account.domain && meta.sellbird?.company_id) {
    await sellbird.post('/api/leados/exclude', { domains: [account.domain] }, { env });
  }
  return { accountId, excluded };
}

/** Undo an exclusion. The override sticks: later syncs won't exclude it again. */
export async function restoreAccount({ accountId, env = process.env }) {
  const account = await knex('accounts').where('id', accountId).first();
  if (!account) throw new HttpError(404, 'Account not found');
  const meta = parseMeta(account.metadata);
  const { excluded, ...rest } = meta;
  await knex('accounts').where('id', accountId).update({
    status: 'active',
    metadata: JSON.stringify({ ...rest, exclusion_override: true }),
    updated_at: knex.fn.now(),
  });
  if (account.domain && meta.sellbird?.company_id) {
    await sellbird.post('/api/leados/restore', { domains: [account.domain] }, { env });
  }
  return { accountId, restored: Boolean(excluded) };
}

/** Foreign accounts with a website that Sellbird doesn't have yet. */
async function pushableAccounts({ tenantId, accountIds, limit = 200 }) {
  let query = knex('accounts')
    .whereNotNull('domain')
    .andWhere('status', 'active')
    .andWhereNot('warmth_state', 'Suppressed')
    .andWhereRaw("(metadata -> 'sellbird') IS NULL")
    .andWhereRaw("lower(country) NOT IN ('india', 'in', 'ind')")
    .andWhereRaw("coalesce(metadata #>> '{prospector,handoff}', '') <> 'leados'")
    .orderBy('total_score', 'desc')
    .limit(limit);
  if (tenantId) query = query.andWhere((b) => b.where('tenant_id', tenantId).orWhereNull('tenant_id'));
  if (accountIds?.length) query = query.whereIn('id', accountIds);
  return query;
}

export async function countPushable({ tenantId }) {
  const rows = await pushableAccounts({ tenantId, limit: 1000 });
  return rows.length;
}

/** Hand foreign accounts to Sellbird. It drafts; a person approves each email. */
export async function pushToSellbird({ tenantId = null, accountIds = null, env = process.env } = {}) {
  const accounts = await pushableAccounts({ tenantId, accountIds });
  if (!accounts.length) return { pushed: 0, created: 0, skipped: [], message: 'Nothing to push: no foreign accounts with a website left.' };

  const contacts = await knex('contacts')
    .whereIn('account_id', accounts.map((a) => a.id))
    .andWhere('do_not_contact', false);
  const suppressed = new Set((await knex('suppression').select('normalized_target')).map((r) => r.normalized_target));
  const byAccount = new Map();
  for (const c of contacts) {
    const email = String(c.work_email || '').toLowerCase();
    if (email && (suppressed.has(email) || suppressed.has(email.split('@')[1]))) continue;
    if (!byAccount.has(c.account_id)) byAccount.set(c.account_id, []);
    byAccount.get(c.account_id).push({ name: c.name || undefined, title: c.role || undefined, email: email || undefined, phone: c.phone || undefined });
  }

  const payload = accounts
    .filter((a) => !suppressed.has(normalizeDomain(a.domain)))
    .map((a) => {
      const meta = parseMeta(a.metadata);
      return {
        ref: a.id,
        name: a.canonical_name,
        domain: a.domain,
        website: meta.website || undefined,
        location: meta.location || a.country,
        industry: a.sector || undefined,
        phone: meta.phone || undefined,
        description: a.why_company || undefined,
        contacts: byAccount.get(a.id) || [],
      };
    });
  if (!payload.length) return { pushed: 0, created: 0, skipped: [], message: 'Every candidate is suppressed.' };

  const result = await sellbird.post('/api/leados/import', { companies: payload }, { env, timeoutMs: 180000 });
  const skipped = [];
  let pushed = 0;
  for (const r of result.results || []) {
    if (!r.ok) { skipped.push({ accountId: r.ref, reason: r.error }); continue; }
    const account = accounts.find((a) => a.id === r.ref);
    if (!account) continue;
    const meta = parseMeta(account.metadata);
    await knex('accounts').where('id', account.id).update({
      metadata: JSON.stringify({ ...meta, sellbird: { company_id: r.company_id, pushed_at: new Date().toISOString(), people: (r.contacts || []).length } }),
      updated_at: knex.fn.now(),
    });
    pushed += 1;
  }
  return { pushed, created: result.created || 0, skipped };
}

export async function listLinkedAccounts({ tenantId = null, limit = 100, view = 'active' } = {}) {
  let query = knex('accounts')
    .whereRaw("(metadata -> 'sellbird') IS NOT NULL")
    .orderBy([{ column: 'total_score', order: 'desc' }, { column: 'updated_at', order: 'desc' }])
    .limit(Math.min(500, Number(limit) || 100))
    .select('id', 'canonical_name', 'domain', 'country', 'sector', 'warmth_state', 'status', 'total_score', 'metadata', 'updated_at');
  query = view === 'excluded' ? query.andWhere('status', 'rejected') : query.andWhereNot('status', 'rejected');
  if (tenantId) query = query.andWhere((b) => b.where('tenant_id', tenantId).orWhereNull('tenant_id'));
  const rows = await query;
  return rows.map((r) => {
    const meta = parseMeta(r.metadata);
    return {
      id: r.id,
      name: r.canonical_name,
      domain: r.domain,
      country: r.country,
      sector: r.sector,
      warmth: r.warmth_state,
      score: Number(r.total_score || 0),
      scoreParts: meta.sellbird?.score || null,
      excluded: r.status === 'rejected' ? (meta.excluded || { code: 'rejected', reason: meta.rejection_reason || 'Rejected' }) : null,
      foundBy: meta.found_by || [meta.discovered_by === 'sellbird' ? 'sellbird' : 'leados'],
      location: meta.location || null,
      website: meta.website || (r.domain ? `https://${r.domain}` : null),
      sellbird: meta.sellbird || {},
      updatedAt: r.updated_at,
    };
  });
}

/** Everything the panel shows, in one call. Offline is an answer, not an error. */
export async function getSellbirdOverview({ tenantId = null, env = process.env } = {}) {
  const cfg = sellbirdConfig(env);
  const linkedQuery = knex('accounts').whereRaw("(metadata -> 'sellbird') IS NOT NULL");
  if (tenantId) linkedQuery.andWhere((b) => b.where('tenant_id', tenantId).orWhereNull('tenant_id'));
  const [linked, pushable] = await Promise.all([
    linkedQuery.select(
      knex.raw("count(*) filter (where status <> 'rejected') as active"),
      knex.raw("count(*) filter (where status = 'rejected') as excluded"),
      knex.raw("count(*) filter (where status <> 'rejected' and total_score >= 60) as strong"),
    ).first(),
    countPushable({ tenantId }),
  ]);
  const base = {
    dashboardUrl: cfg.dashboardUrl,
    linkedAccounts: Number(linked?.active || 0),
    excludedAccounts: Number(linked?.excluded || 0),
    strongAccounts: Number(linked?.strong || 0),
    pushable,
  };
  if (!sellbirdConfigured(env)) return { ...base, connected: false, reason: 'not_configured' };

  try {
    const [exported, mode, providers, discovery, usage] = await Promise.all([
      sellbird.get('/api/leados/export?limit=1', { env }),
      sellbird.get('/api/sending-mode', { env }).catch(() => null),
      sellbird.get('/api/discover/providers', { env }).catch(() => null),
      sellbird.get('/api/leados/discover', { env }).catch(() => null),
      sellbird.get('/api/usage', { env }).catch(() => null),
    ]);
    const s = exported.summary || {};
    return {
      ...base,
      connected: true,
      totals: {
        companies: s.companies || 0,
        people: Object.values(s.prospects || {}).reduce((a, b) => a + Number(b || 0), 0),
        verified: Number(s.emails?.verified || 0),
        risky: Number(s.emails?.risky || 0),
        waiting: Number(s.outbox?.pending_review || 0),
        approved: Number(s.outbox?.approved || 0),
        sent: Number(s.outbox?.sent || 0),
        failed: Number(s.outbox?.failed || 0),
        replied: Number(s.prospects?.replied || 0) + Number(s.prospects?.meeting || 0),
        optedOut: Number(s.prospects?.opted_out || 0),
      },
      emails: s.emails || {},
      sending: mode ? { mode: mode.mode, provider: mode.provider, held: mode.held } : null,
      providers: (providers?.providers || []).map((p) => ({
        key: p.key, label: p.label, kind: p.kind, cost: p.cost_note, free: !p.needs_key, ready: p.configured,
      })),
      defaultProvider: providers?.default || 'osm',
      discovery: discovery ? { running: discovery.running, params: discovery.params, report: discovery.report, startedAt: discovery.started_at, finishedAt: discovery.finished_at } : null,
      usage: usage || null,
    };
  } catch (err) {
    return { ...base, connected: false, reason: 'unreachable', error: err.message };
  }
}

function cleanDiscovery(body = {}) {
  const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[\n,;]+/))
    .map((s) => String(s).trim()).filter(Boolean);
  // A city keeps its "City, ST" comma: cities are split on new lines and semicolons only.
  const cities = Array.isArray(body.cities) ? body.cities.map((s) => String(s).trim()).filter(Boolean)
    : String(body.cities || '').split(/[\n;]+/).map((s) => s.trim()).filter(Boolean);
  return {
    provider: String(body.provider || 'osm'),
    terms: list(body.terms),
    cities,
    limit: Math.max(1, Math.min(200, Number(body.limit) || 50)),
    max_spend: Math.max(0, Math.min(25, Number(body.maxSpend ?? body.max_spend ?? 1))),
  };
}

export async function estimateDiscovery(body, { env = process.env } = {}) {
  return sellbird.post('/api/leados/discover/estimate', cleanDiscovery(body), { env });
}

export async function runDiscovery(body, { env = process.env } = {}) {
  const clean = cleanDiscovery(body);
  const estimate = await sellbird.post('/api/leados/discover/estimate', clean, { env });
  if (estimate.estimated_cost > clean.max_spend) {
    throw new HttpError(400, `This search would cost about $${estimate.estimated_cost.toFixed(2)}, over the $${clean.max_spend.toFixed(2)} cap.`);
  }
  const started = await sellbird.post('/api/leados/discover', clean, { env });
  return { ...started, estimate };
}

export async function discoveryStatus({ env = process.env } = {}) {
  return sellbird.get('/api/leados/discover', { env });
}

/* Background sync: keeps reply state and warmth current without a click. */
let timer = null;
let running = false;

export function startSellbirdSync({ env = process.env, log = console } = {}) {
  if (timer || !sellbirdConfigured(env)) return false;
  const minutes = Math.max(5, Number(env.SELLBIRD_SYNC_MINUTES || 15));
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // LeadOS's engines feed Sellbird, and Sellbird's finds come back: one pool.
      if (!/^(0|false|no|off)$/i.test(String(env.SELLBIRD_AUTO_PUSH ?? 'true'))) {
        const pushed = await pushToSellbird({ env }).catch((err) => ({ pushed: 0, error: err.message }));
        if (pushed.pushed) log.info?.(`[sellbird] handed ${pushed.pushed} foreign accounts to Sellbird`);
      }
      const result = await syncFromSellbird({ env });
      if (result.created || result.warmed) log.info?.(`[sellbird] synced ${result.companies} companies (${result.created} new, ${result.warmed} warmer)`);
    } catch (err) {
      log.warn?.(`[sellbird] sync skipped: ${err.message}`);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, minutes * 60 * 1000);
  timer.unref?.();
  setTimeout(tick, 15000).unref?.();
  return true;
}

export function stopSellbirdSync() {
  if (timer) clearInterval(timer);
  timer = null;
}

/* ------------------------------------------------------------------ */
/* Mail monitor: Sellbird's Outbox and replies, plus LeadOS's own sends */
/* ------------------------------------------------------------------ */

function mailItem(r) {
  const ctx = r.context && typeof r.context === 'object' ? r.context : {};
  const name = [r.first_name, r.last_name].filter(Boolean).join(' ').trim();
  return {
    id: r.id,
    source: 'sellbird',
    status: r.status,
    to: r.to_email || r.prospect_email || null,
    name: ctx.contact || r.prospect_name || name || null,
    title: ctx.contact_title || null,
    emailStatus: ctx.email_status || null,
    website: ctx.website || null,
    company: ctx.company || r.company || r.company_name || null,
    subject: r.subject || '',
    body: r.body || '',
    step: Number(r.step || 1),
    kind: r.kind || 'sequence',
    sendAt: r.send_at || null,
    sentAt: r.sent_at || null,
    error: r.error || null,
    updatedAt: r.updated_at || r.created_at || null,
  };
}

async function leadosSends({ tenantId }) {
  const q = knex('outreach as o')
    .leftJoin('contacts as c', 'c.id', 'o.contact_id')
    .leftJoin('accounts as a', 'a.id', 'o.account_id')
    .where((b) => b.whereIn('o.approval_state', ['approved', 'sending', 'sent']).orWhereNotNull('o.error'))
    .orderBy('o.updated_at', 'desc')
    .limit(50)
    .select('o.id', 'o.approval_state', 'o.subject', 'o.body', 'o.sent_at', 'o.error', 'o.updated_at', 'o.framework',
      'c.work_email', 'c.name as contact_name', 'a.canonical_name');
  if (tenantId) q.andWhere((b) => b.where('o.tenant_id', tenantId).orWhereNull('o.tenant_id'));
  const rows = await q;
  return rows.map((r) => ({
    id: r.id,
    source: 'leados',
    status: r.approval_state === 'approved' && r.error ? 'failed' : r.approval_state,
    to: r.work_email,
    name: r.contact_name,
    company: r.canonical_name,
    subject: r.subject,
    body: r.body,
    step: r.framework?.startsWith('follow_up') ? Number(r.framework.slice(-1)) + 1 : 1,
    kind: 'sequence',
    sentAt: r.sent_at,
    error: r.error,
    updatedAt: r.updated_at,
  }));
}

/** Every email in one place: waiting, scheduled, sent, failed, and the replies. */
export async function getMail({ tenantId = null, env = process.env } = {}) {
  const leados = await leadosSends({ tenantId });
  const dashboardUrl = sellbirdConfig(env).dashboardUrl;
  if (!sellbirdConfigured(env)) return { connected: false, reason: 'not_configured', dashboardUrl, leados };
  try {
    const [outbox, conversations] = await Promise.all([
      sellbird.get('/api/outbox', { env }),
      sellbird.get('/api/conversations', { env }),
    ]);
    if (outbox.error) throw new HttpError(502, outbox.error);
    const convos = Array.isArray(conversations) ? conversations : (conversations.conversations || []);
    return {
      connected: true,
      dashboardUrl,
      paused: Boolean(outbox.paused),
      pending: (outbox.pending || []).map(mailItem),
      scheduled: (outbox.approved || []).map(mailItem),
      sent: (outbox.sent || []).map(mailItem),
      failed: (outbox.failed || []).map(mailItem),
      replies: convos.map((c) => ({
        id: c.id,
        name: [c.first_name, c.last_name].filter(Boolean).join(' ').trim() || null,
        email: c.prospect_email || null,
        company: c.company || null,
        intent: c.intent || null,
        stage: c.stage || null,
        status: c.status || null,
        updatedAt: c.updated_at || null,
        thread: (c.thread || []).map((m) => ({
          from: m.sender || m.role || m.from || 'unknown',
          text: m.content || m.text || m.body || '',
          at: m.timestamp || m.at || m.created_at || null,
        })),
      })),
      leados,
    };
  } catch (err) {
    return { connected: false, reason: 'unreachable', error: err.message, dashboardUrl, leados };
  }
}

/** A person approves or rejects one Sellbird draft from LeadOS. */
export async function decideMail({ id, action, env = process.env }) {
  if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'Approve or reject only.');
  const result = await sellbird.post(`/api/outbox/${encodeURIComponent(id)}/${action}`, {}, { env });
  if (result.success === false) throw new HttpError(409, result.message || `Sellbird would not ${action} that email.`);
  return { id, action, ok: true };
}
