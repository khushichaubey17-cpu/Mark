import knex from '../db/knex.js';
import { uid, now, HttpError } from '../lib/util.js';
import { registerHandler } from '../lib/queue.js';
import { auditWebsite } from '../lib/websiteAudit.js';
import { generateJson } from '../lib/llm.js';
import { sellbirdConfigured } from '../lib/sellbird.js';
import { mailerStatus } from '../lib/mailer.js';
import { upsertAccount, recordEvidence, recordSignal, saveAccountContact } from './leadGraph.js';
import { createOutreachDraft, isTargetSuppressed, outreachDailyCap } from './outreachEngine.js';
import {
  REVENUE_BUCKETS,
  DEFAULT_FOCUS,
  bucketInfo,
  revenueBucketSql,
  parseSegment,
  pickDecisionMakers,
  readAudit,
  scoreProspect,
  verdictFor,
  excludeCompany,
  recommendedService,
  chooseSegment,
  segmentOdds,
  passesFocus,
  PITCH_SCHEMA,
  pitchPrompt,
  fallbackPitch,
  cleanPitch,
  firstNameOf,
} from '../lib/prospector.js';

const REFRESH_CHUNK = 1000000;
const BATCH = 24;
const CONCURRENCY = 6;
const STALE_CLAIM_MINUTES = 30;
const TICK_MINUTES = 3;
const HANDOFFS = new Set(['leados', 'sellbird']);
const REVERIFY_MS = 20 * 3600000;
const POSITIVE = ['replied_positive', 'meeting', 'proposal', 'won'];

function json(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return fallback; }
  }
  return value;
}

function midnight() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function poolReady() {
  const [pool, companies] = await Promise.all([knex.schema.hasTable('contact_pool'), knex.schema.hasTable('pool_companies')]);
  return pool && companies;
}

const STATE_DEFAULTS = {
  enabled: false,
  daily_audit_cap: 300,
  daily_promote_cap: 20,
  min_score: 62,
  handoff: 'leados',
  focus: DEFAULT_FOCUS,
};

function shapeState(row, tenantId) {
  const r = row || { tenant_id: tenantId, ...STATE_DEFAULTS };
  return {
    tenantId: r.tenant_id,
    enabled: Boolean(r.enabled),
    dailyAuditCap: Number(r.daily_audit_cap),
    dailyPromoteCap: Number(r.daily_promote_cap),
    minScore: Number(r.min_score),
    handoff: r.handoff,
    focus: { ...DEFAULT_FOCUS, ...json(r.focus, {}) },
    lastTickAt: r.last_tick_at || null,
    lastError: r.last_error || null,
  };
}

export async function getState(tenantId) {
  const row = await knex('prospector_state').where({ tenant_id: tenantId }).first();
  return shapeState(row, tenantId);
}

function intIn(v, lo, hi, field) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new HttpError(400, `${field} must be a whole number from ${lo} to ${hi}`);
  return n;
}

export async function updateState(tenantId, patch = {}) {
  const current = await getState(tenantId);
  const row = {
    tenant_id: tenantId,
    enabled: current.enabled,
    daily_audit_cap: current.dailyAuditCap,
    daily_promote_cap: current.dailyPromoteCap,
    min_score: current.minScore,
    handoff: current.handoff,
    focus: current.focus,
  };
  if ('enabled' in patch) row.enabled = Boolean(patch.enabled);
  if ('dailyAuditCap' in patch) row.daily_audit_cap = intIn(patch.dailyAuditCap, 0, 5000, 'Daily audits');
  if ('dailyPromoteCap' in patch) row.daily_promote_cap = intIn(patch.dailyPromoteCap, 0, 200, 'Daily accounts');
  if ('minScore' in patch) row.min_score = intIn(patch.minScore, 30, 95, 'Minimum score');
  if ('handoff' in patch) {
    if (!HANDOFFS.has(patch.handoff)) throw new HttpError(400, 'Handoff must be leados or sellbird');
    row.handoff = patch.handoff;
  }
  if ('focus' in patch) {
    const f = patch.focus || {};
    const keys = new Set(REVENUE_BUCKETS.map((b) => b.key).concat('unknown'));
    const list = (v) => (Array.isArray(v) ? v.map((s) => String(s).trim()).filter(Boolean).slice(0, 60) : []);
    const buckets = list(f.buckets).filter((k) => keys.has(k));
    row.focus = { buckets, industries: list(f.industries), excludeIndustries: list(f.excludeIndustries) };
  }
  await knex('prospector_state')
    .insert({ ...row, focus: JSON.stringify(row.focus), updated_at: knex.fn.now() })
    .onConflict('tenant_id')
    .merge();
  return getState(tenantId);
}

async function getMeta(key) {
  const row = await knex('prospector_meta').where({ key }).first();
  return json(row?.value, {});
}

async function setMeta(key, value) {
  await knex('prospector_meta')
    .insert({ key, value: JSON.stringify(value), updated_at: knex.fn.now() })
    .onConflict('key')
    .merge();
}

export async function refreshNeeded() {
  if (!(await poolReady())) return false;
  const [{ max }] = await knex('contact_pool').max('id as max');
  const meta = await getMeta('pool_refresh');
  return Number(max || 0) > Number(meta.lastId || 0);
}

export async function refreshCompanies({ log = console } = {}) {
  if (!(await poolReady())) return { added: 0, ready: false };
  const [{ max }] = await knex('contact_pool').max('id as max');
  const top = Number(max || 0);
  let lastId = Number((await getMeta('pool_refresh')).lastId || 0);
  const rb = revenueBucketSql('c.revenue_band');
  let touched = 0;
  while (lastId < top) {
    const upTo = Math.min(top, lastId + REFRESH_CHUNK);
    const result = await knex.raw(
      `INSERT INTO pool_companies (website_host, company, industry, sub_industry, revenue_raw, revenue_bucket, employee_band, state, city, phone, contacts, segment)
       SELECT host, company, industry, sub_industry, revenue_band, bucket, employee_band, state, city, phone, n,
              coalesce(nullif(industry, ''), 'Unknown') || '|' || bucket
         FROM (
           SELECT DISTINCT ON (c.website_host)
                  c.website_host AS host, c.company, c.industry, c.sub_industry, c.revenue_band, c.employee_band,
                  c.state, c.city, c.phone_normalized AS phone,
                  count(*) OVER (PARTITION BY c.website_host) AS n,
                  ${rb.expr} AS bucket
             FROM contact_pool c ${rb.lateral}
            WHERE c.website_host IS NOT NULL AND c.country_code = 'US' AND c.id > ? AND c.id <= ?
            ORDER BY c.website_host, (c.industry IS NULL), (c.revenue_band IS NULL), c.id
         ) s
       ON CONFLICT (website_host) DO UPDATE SET contacts = pool_companies.contacts + EXCLUDED.contacts`,
      [lastId, upTo]
    );
    touched += result.rowCount || 0;
    lastId = upTo;
    await setMeta('pool_refresh', { lastId, at: now() });
    log.info?.(`[prospector] companies refreshed up to contact ${lastId} of ${top}`);
  }
  return { touched, ready: true };
}

async function segmentStats() {
  const [base, outcomes] = await Promise.all([
    knex('pool_companies')
      .select('segment')
      .count('* as total')
      .select(knex.raw("count(*) FILTER (WHERE status = 'new') AS remaining"))
      .select(knex.raw('count(*) FILTER (WHERE audited_at IS NOT NULL) AS audited'))
      .select(knex.raw("count(*) FILTER (WHERE status IN ('qualified', 'promoted')) AS qualified"))
      .select(knex.raw("count(*) FILTER (WHERE status = 'promoted') AS promoted"))
      .groupBy('segment'),
    knex('pool_companies as p')
      .join('accounts as a', 'a.id', 'p.account_id')
      .leftJoin('outreach as o', 'o.account_id', 'a.id')
      .select('p.segment')
      .select(knex.raw("count(DISTINCT p.website_host) FILTER (WHERE a.warmth_state IN ('Engaged', 'Opportunity') OR o.approval_state = 'sent') AS contacted"))
      .select(knex.raw("count(DISTINCT p.website_host) FILTER (WHERE a.warmth_state = 'Opportunity' OR o.outcome = ANY(?)) AS won", [POSITIVE]))
      .groupBy('p.segment'),
  ]);
  const byOutcome = new Map(outcomes.map((o) => [o.segment, o]));
  return base.map((s) => {
    const o = byOutcome.get(s.segment) || {};
    const { industry, bucket } = parseSegment(s.segment);
    return {
      segment: s.segment,
      industry,
      bucket,
      total: Number(s.total),
      remaining: Number(s.remaining),
      audited: Number(s.audited),
      qualified: Number(s.qualified),
      promoted: Number(s.promoted),
      contacted: Number(o.contacted || 0),
      won: Number(o.won || 0),
    };
  });
}

async function releaseStaleClaims() {
  await knex('pool_companies')
    .where('status', 'auditing')
    .andWhere('claimed_at', '<', knex.raw(`now() - interval '${STALE_CLAIM_MINUTES} minutes'`))
    .update({ status: 'new', claimed_at: null });
}

async function claimBatch(segment, size) {
  const result = await knex.raw(
    `UPDATE pool_companies SET status = 'auditing', claimed_at = now()
      WHERE website_host IN (
        SELECT website_host FROM pool_companies
         WHERE segment = ? AND status = 'new'
         ORDER BY md5(website_host)
         LIMIT ?
         FOR UPDATE SKIP LOCKED)
      RETURNING *`,
    [segment, size]
  );
  return result.rows || [];
}

async function loadPeople(host) {
  return knex('contact_pool')
    .where('website_host', host)
    .select('first_name', 'last_name', 'title', 'email', 'phone_normalized as phone')
    .limit(300);
}

function personView(c) {
  if (!c) return null;
  return {
    name: [c.first_name, c.last_name].filter(Boolean).join(' ') || null,
    first_name: c.first_name || null,
    last_name: c.last_name || null,
    title: c.title || null,
    email: c.email,
    phone: c.phone || null,
    rank: c.rank,
    onHost: c.onHost,
    named: c.named,
  };
}

async function pmap(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]).catch((e) => ({ error: e }));
    }
  });
  await Promise.all(workers);
  return out;
}

export async function auditCompany(row, { minScore, audit = auditWebsite } = {}) {
  const host = row.website_host;
  const exclusion = excludeCompany({ host, company: row.company });
  const people = pickDecisionMakers(await loadPeople(host), { host, bucket: row.revenue_bucket });
  let result = null;
  let read = { verdict: 'dead', pain: 0, alive: 0, findings: [], reason: 'Not checked' };
  if (!exclusion) {
    result = await audit(host, { country: 'US' });
    read = readAudit(result);
  }
  const score = scoreProspect({ bucket: row.revenue_bucket, read, people });
  const verdict = verdictFor({ read, people, score, minScore, exclusion });
  const update = {
    status: verdict.status,
    reason: verdict.reason,
    score: score.total,
    fit_score: score.fit,
    pain_score: score.pain,
    reach_score: score.reach,
    estimated_value: score.value,
    website_status: result?.website_status || null,
    findings: JSON.stringify(read.findings),
    decision_maker: JSON.stringify({ primary: personView(people.primary), backups: people.backups.map(personView) }),
    audited_at: knex.fn.now(),
    claimed_at: null,
  };
  await knex('pool_companies').where({ website_host: host }).update(update);
  return { host, ...verdict, score: score.total };
}

function senderOf(env = process.env) {
  const company = String(env.OUTREACH_COMPANY_NAME || 'Oraik Systems LLP').trim();
  return { company, name: String(env.OUTREACH_FROM_NAME || company).trim() };
}

export async function writePitch(row, { env = process.env, generate = generateJson } = {}) {
  const dm = json(row.decision_maker, {});
  const findings = json(row.findings, []);
  const sender = senderOf(env);
  const args = {
    company: row.company || row.website_host,
    host: row.website_host,
    firstName: firstNameOf(dm.primary),
    title: dm.primary?.title || null,
    industry: row.industry,
    city: row.city,
    state: row.state,
    findings,
    sender,
    service: recommendedService(findings),
  };
  const fallback = fallbackPitch(args);
  const { system, user } = pitchPrompt(args);
  const res = await generate({ system, user, schema: PITCH_SCHEMA, fallback: () => fallback, fast: true, temperature: 0.5 });
  const cleaned = res.fallback ? null : cleanPitch(res.data, { host: row.website_host });
  if (cleaned) return { ...cleaned, model: res.model || null, fallback: false };
  return { ...fallback, model: null, fallback: true, reason: res.reason || 'Model output was unusable' };
}

function draftFooter(env = process.env) {
  const address = String(env.OUTREACH_POSTAL_ADDRESS || '').trim();
  return '\n\n' + (address ? address + '\n' : '') + 'To opt out of future messages, reply unsubscribe.';
}

function locationOf(row) {
  return [row.city, row.state].filter(Boolean).join(', ');
}

export async function promoteCompany(host, { tenantId, handoff = 'leados', minScore = 0, env = process.env, generate, audit } = {}) {
  let row = await knex('pool_companies').where({ website_host: host }).first();
  if (!row) throw new HttpError(404, 'Company not found in the pool');
  if (row.account_id) return { host, accountId: row.account_id, alreadyPromoted: true };
  if (!row.audited_at || Date.now() - new Date(row.audited_at).getTime() > REVERIFY_MS) {
    const recheck = await auditCompany(row, { minScore, audit });
    row = await knex('pool_companies').where({ website_host: host }).first();
    if (recheck.status !== 'qualified') return { host, rechecked: true, status: recheck.status, reason: recheck.reason };
  }
  const dm = json(row.decision_maker, {});
  const findings = json(row.findings, []);
  if (!dm.primary?.email) throw new HttpError(400, 'No one on file to email at this company');
  if (!findings.length) throw new HttpError(400, 'Audit this company before promoting it');

  if (await isTargetSuppressed(host)) {
    await knex('pool_companies').where({ website_host: host }).update({ status: 'excluded', reason: 'Domain is on the suppression list' });
    return { host, suppressed: true };
  }

  const existing = await knex('accounts').where('domain', host).first();
  if (existing) {
    await knex('pool_companies').where({ website_host: host }).update({ status: 'known', reason: 'Already an account', account_id: existing.id });
    return { host, accountId: existing.id, known: true };
  }

  const bucket = bucketInfo(row.revenue_bucket);
  const service = recommendedService(findings);
  const loc = locationOf(row);
  const sellbirdHandoff = handoff === 'sellbird' && sellbirdConfigured(env);
  const { account, created } = await upsertAccount({
    canonicalName: row.company || host,
    domain: host,
    country: 'United States',
    sector: row.industry || 'Business',
    warmthState: 'Cold',
    whyCompany: [`${bucket.label} revenue`, row.industry, loc ? `in ${loc}` : null, row.employee_band ? `${row.employee_band} employees` : null]
      .filter(Boolean).join(' · '),
    whyNow: findings[0].line,
    recommendedService: service,
    estimatedValue: row.estimated_value || bucket.value,
    fitScore: row.fit_score || 0,
    painScore: row.pain_score || 0,
    intentScore: row.reach_score || 0,
    totalScore: row.score || 0,
    metadata: {
      prospector: { segment: row.segment, handoff: sellbirdHandoff ? 'sellbird' : 'leados', revenue: bucket.label, employees: row.employee_band || null },
      website: 'https://' + host,
      location: [loc, 'United States'].filter(Boolean).join(', '),
      phone: row.phone || undefined,
    },
    verifiedAt: new Date(row.audited_at).toISOString(),
    tenantId,
  });
  if (!created) {
    await knex('pool_companies').where({ website_host: host }).update({ status: 'known', reason: 'Already an account', account_id: account.id });
    return { host, accountId: account.id, known: true };
  }

  const evidence = await recordEvidence({
    url: 'https://' + host,
    excerpt: findings.map((f) => f.line).join('; '),
    provenance: { source: 'prospector', audited_at: row.audited_at },
  });
  await recordSignal({
    accountId: account.id,
    sourceId: 'contact_pool',
    type: 'website_gap',
    confidence: 0.8,
    evidenceId: evidence.id,
    metadata: { pain: row.pain_score, findings: findings.map((f) => f.key) },
  });

  let primaryContactId = null;
  for (const person of [dm.primary, ...(dm.backups || [])].filter(Boolean)) {
    const { contact } = await saveAccountContact({
      accountId: account.id,
      name: person.name,
      role: person.title || 'Decision maker',
      workEmail: person.email,
      phone: person.phone,
      sourceId: 'contact_pool',
      jurisdiction: 'US',
    });
    if (contact && !primaryContactId) primaryContactId = contact.id;
  }

  await knex('audits').insert({
    id: uid('aud_'),
    account_id: account.id,
    score_json: JSON.stringify({ fit: row.fit_score, pain: row.pain_score, reach: row.reach_score, total: row.score }),
    findings_json: JSON.stringify(findings.map((f) => f.line)),
    recommended_offer: service,
    model_version: 'prospector-v1',
    created_at: knex.fn.now(),
  });

  const pitch = await writePitch(row, { env, generate });
  let draftId = null;
  if (!sellbirdHandoff && primaryContactId) {
    const draft = await createOutreachDraft({
      accountId: account.id,
      contactId: primaryContactId,
      framework: 'website_gap',
      customSubject: pitch.subject,
      customBody: pitch.body + draftFooter(env),
      tenantId,
    });
    draftId = draft.id;
  }

  await knex('pool_companies').where({ website_host: host }).update({
    status: 'promoted',
    account_id: account.id,
    tenant_id: tenantId,
    pitch: JSON.stringify({ ...pitch, draftId }),
    promoted_at: knex.fn.now(),
  });
  return { host, accountId: account.id, draftId, handoff: sellbirdHandoff ? 'sellbird' : 'leados', pitchFallback: pitch.fallback };
}

async function countSince(column, since) {
  const [{ n }] = await knex('pool_companies').where(column, '>=', since).count('* as n');
  return Number(n);
}

export async function runTick({ tenantId, force = false, env = process.env, audit, generate, rng, log = console } = {}) {
  const state = await getState(tenantId);
  if (!state.enabled && !force) return { skipped: 'Prospector is off' };
  if (!(await poolReady())) return { skipped: 'No contact pool on this server' };
  const [{ n: companies }] = await knex('pool_companies').count('* as n');
  if (!Number(companies)) return { skipped: 'The company index is still being built' };

  await releaseStaleClaims();
  const today = midnight();
  const auditedToday = await countSince('audited_at', today);
  const auditRoom = Math.max(0, state.dailyAuditCap - auditedToday);

  const summary = { segments: [], audited: 0, qualified: 0, promoted: 0, dead: 0, rejected: 0, errors: 0 };
  let room = Math.min(BATCH, auditRoom);
  if (room > 0) {
    const segments = await segmentStats();
    const tried = new Set();
    while (room > 0 && tried.size < 4) {
      const pick = chooseSegment(segments.filter((s) => !tried.has(s.segment)), { focus: state.focus, rng });
      if (!pick) break;
      tried.add(pick.segment);
      const batch = await claimBatch(pick.segment, room);
      if (!batch.length) continue;
      room -= batch.length;
      summary.segments.push(pick.segment);
      const results = await pmap(batch, CONCURRENCY, (row) => auditCompany(row, { minScore: state.minScore, audit }));
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (!r || r.error) {
          summary.errors++;
          await knex('pool_companies').where({ website_host: batch[i].website_host }).update({
            status: 'rejected',
            reason: 'Could not check: ' + String(r?.error?.message || 'unknown error').slice(0, 200),
            audited_at: knex.fn.now(),
            claimed_at: null,
          });
          continue;
        }
        summary.audited++;
        if (r.status === 'qualified') summary.qualified++;
        else if (r.status === 'dead') summary.dead++;
        else summary.rejected++;
      }
    }
  }

  const promotedToday = await countSince('promoted_at', today);
  const promoteRoom = Math.max(0, state.dailyPromoteCap - promotedToday);
  if (promoteRoom > 0) {
    const best = await knex('pool_companies').where('status', 'qualified').orderBy('score', 'desc').limit(promoteRoom).select('website_host');
    for (const { website_host: host } of best) {
      try {
        const res = await promoteCompany(host, { tenantId, handoff: state.handoff, minScore: state.minScore, env, generate, audit });
        if (res.accountId && !res.known && !res.alreadyPromoted) summary.promoted++;
      } catch (e) {
        summary.errors++;
        log.warn?.(`[prospector] could not promote ${host}: ${e.message}`);
      }
    }
  }

  await knex('prospector_state')
    .insert({ tenant_id: tenantId, last_tick_at: knex.fn.now(), last_error: null, focus: JSON.stringify(state.focus) })
    .onConflict('tenant_id')
    .merge(['last_tick_at', 'last_error']);
  if (summary.audited || summary.promoted) {
    log.info?.(`[prospector] ${summary.segments.join(', ') || '-'}: audited ${summary.audited}, qualified ${summary.qualified}, promoted ${summary.promoted}`);
  }
  return summary;
}

async function queueOnce(kind, tenantId, payload, { scheduled = false, minGapMs = 0 } = {}) {
  return knex.transaction(async (trx) => {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [kind + ':' + tenantId]);
    const pending = await trx('jobs').where({ tenant_id: tenantId, kind }).whereIn('status', ['queued', 'running']).first();
    if (pending) return pending.id;
    if (scheduled && minGapMs) {
      const last = await trx('jobs').where({ tenant_id: tenantId, kind }).whereIn('status', ['done', 'failed']).orderBy('finished_at', 'desc').first();
      if (last?.finished_at && Date.now() - new Date(last.finished_at).getTime() < minGapMs) return null;
    }
    const id = uid('job_');
    await trx('jobs').insert({ id, tenant_id: tenantId, kind, payload: JSON.stringify(payload || {}), status: 'queued', priority: kind === 'prospector_refresh' ? 110 : 120, created_at: now() });
    return id;
  });
}

export function queueTick(tenantId, opts = {}) {
  return queueOnce('prospector_tick', tenantId, { tenantId, force: Boolean(opts.force) }, opts);
}

export function queueRefresh(tenantId) {
  return queueOnce('prospector_refresh', tenantId, { tenantId });
}

registerHandler('prospector_tick', async ({ tenantId, force }) => {
  try {
    await runTick({ tenantId, force });
  } catch (e) {
    await knex('prospector_state').where({ tenant_id: tenantId }).update({ last_error: String(e.message).slice(0, 500) }).catch(() => {});
    throw e;
  }
});

registerHandler('prospector_refresh', async () => {
  await refreshCompanies();
});

let timer = null;
let startupTimer = null;

export function startProspectorScheduler({ log = console } = {}) {
  if (timer) return;
  const tick = async () => {
    if (!(await poolReady())) return;
    const tenants = await knex('prospector_state').where({ enabled: true }).select('tenant_id');
    if (await refreshNeeded()) {
      const first = tenants[0]?.tenant_id || (await knex('tenants').orderBy('created_at').first())?.id;
      if (first) await queueRefresh(first);
    }
    for (const t of tenants) await queueTick(t.tenant_id, { scheduled: true, minGapMs: (TICK_MINUTES - 0.5) * 60000 });
  };
  const poll = () => tick().catch((e) => log.warn?.('[prospector] schedule failed:', e.message));
  startupTimer = setTimeout(poll, 20000);
  startupTimer.unref?.();
  timer = setInterval(poll, TICK_MINUTES * 60000);
  timer.unref?.();
}

export function stopProspectorScheduler() {
  clearInterval(timer);
  clearTimeout(startupTimer);
  timer = startupTimer = null;
}

function prospectView(r) {
  const dm = json(r.decision_maker, {});
  const findings = json(r.findings, []);
  const pitch = json(r.pitch, null);
  const { industry, bucket } = parseSegment(r.segment);
  return {
    host: r.website_host,
    company: r.company || r.website_host,
    industry,
    subIndustry: r.sub_industry || null,
    bucket,
    revenue: bucketInfo(bucket).label,
    employees: r.employee_band || null,
    location: locationOf(r) || null,
    status: r.status,
    reason: r.reason || null,
    score: r.score,
    fit: r.fit_score,
    pain: r.pain_score,
    reach: r.reach_score,
    value: r.estimated_value,
    websiteStatus: r.website_status,
    findings,
    contact: dm.primary || null,
    backups: dm.backups || [],
    contacts: r.contacts,
    pitch,
    accountId: r.account_id || null,
    auditedAt: r.audited_at || null,
    promotedAt: r.promoted_at || null,
  };
}

const PASSED = ['rejected', 'dead', 'excluded', 'known', 'skipped'];

export async function listProspects({ status = 'qualified', segment = null, q = null, limit = 50, offset = 0 } = {}) {
  let query = knex('pool_companies');
  if (status === 'passed') query = query.whereIn('status', PASSED);
  else if (status && status !== 'all') query = query.where('status', status);
  else query = query.whereNotNull('audited_at');
  if (segment) query = query.where('segment', segment);
  if (q) query = query.where((b) => b.whereILike('company', `%${q}%`).orWhereILike('website_host', `%${q}%`));
  const rows = await query
    .orderBy(status === 'promoted' ? 'promoted_at' : 'score', 'desc', 'last')
    .orderBy('audited_at', 'desc')
    .limit(Math.min(200, Number(limit) || 50))
    .offset(Number(offset) || 0);
  return rows.map(prospectView);
}

export async function getProspect(host) {
  const row = await knex('pool_companies').where({ website_host: host }).first();
  if (!row) throw new HttpError(404, 'Company not found in the pool');
  const view = prospectView(row);
  if (row.account_id) {
    const [account, outreach] = await Promise.all([
      knex('accounts').where('id', row.account_id).select('id', 'warmth_state', 'status', 'metadata').first(),
      knex('outreach').where('account_id', row.account_id).orderBy('created_at', 'desc')
        .select('id', 'approval_state', 'subject', 'body', 'sent_at', 'error', 'outcome').first(),
    ]);
    const meta = json(account?.metadata, {});
    view.account = account ? { id: account.id, warmth: account.warmth_state, status: account.status, sellbird: Boolean(meta.sellbird?.company_id) } : null;
    view.outreach = outreach || null;
  }
  return view;
}

export async function skipProspect(host, reason = 'Skipped by a rep') {
  const n = await knex('pool_companies').where({ website_host: host }).whereNot('status', 'promoted').update({ status: 'skipped', reason });
  if (!n) throw new HttpError(400, 'Only a company that is not yet an account can be skipped');
  return getProspect(host);
}

async function estimatedRows(table) {
  const r = await knex.raw('SELECT reltuples::bigint AS n FROM pg_class WHERE relname = ?', [table]);
  return Math.max(0, Number(r.rows?.[0]?.n || 0));
}

export async function getOverview(tenantId, { env = process.env } = {}) {
  const state = await getState(tenantId);
  const handoff = {
    sellbird: sellbirdConfigured(env),
    mailer: mailerStatus(env).ready,
    dailySendCap: outreachDailyCap(env),
  };
  if (!(await poolReady())) return { ready: false, state, handoff };

  const today = midnight();
  const since = new Date(Date.now() - 13 * 86400000);
  since.setHours(0, 0, 0, 0);
  const [contactsEstimate, byStatus, segments, findingCounts, daily, refreshMeta, auditedToday, promotedToday, jobs, value] = await Promise.all([
    estimatedRows('contact_pool'),
    knex('pool_companies').select('status').count('* as n').groupBy('status'),
    segmentStats(),
    knex.raw(`SELECT f->>'key' AS key, count(*) AS n FROM pool_companies, jsonb_array_elements(findings) f
               WHERE audited_at IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`),
    knex.raw(`SELECT d::date AS day,
                     (SELECT count(*) FROM pool_companies WHERE audited_at >= d AND audited_at < d + interval '1 day') AS audited,
                     (SELECT count(*) FROM pool_companies WHERE promoted_at >= d AND promoted_at < d + interval '1 day') AS promoted
                FROM generate_series(?::timestamptz, now(), interval '1 day') d ORDER BY d`, [since.toISOString()]),
    getMeta('pool_refresh'),
    countSince('audited_at', today),
    countSince('promoted_at', today),
    knex('jobs').whereIn('kind', ['prospector_tick', 'prospector_refresh']).whereIn('status', ['queued', 'running']).select('kind', 'status'),
    knex('pool_companies')
      .select(knex.raw("coalesce(sum(estimated_value) FILTER (WHERE status = 'promoted'), 0) AS promoted"))
      .select(knex.raw("coalesce(sum(estimated_value) FILTER (WHERE status = 'qualified'), 0) AS ready"))
      .first(),
  ]);

  const statusCounts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)]));
  const companies = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  const focused = segments.filter((s) => passesFocus(s, state.focus));
  const sum = (rows, k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const contacted = sum(segments, 'contacted');
  const won = sum(segments, 'won');

  const segmentRows = segments
    .filter((s) => s.audited > 0 || passesFocus(s, state.focus))
    .map((s) => {
      const odds = segmentOdds(s);
      return {
        ...s,
        label: s.industry,
        revenue: bucketInfo(s.bucket).label,
        inFocus: passesFocus(s, state.focus),
        qualifyRate: s.audited ? s.qualified / s.audited : null,
        expectedValue: Math.round(odds.qualifyRate * odds.replyRate * odds.value),
      };
    })
    .sort((a, b) => b.expectedValue - a.expectedValue)
    .slice(0, 40);

  return {
    ready: true,
    state,
    handoff,
    building: jobs.some((j) => j.kind === 'prospector_refresh') || (companies === 0),
    running: jobs.some((j) => j.kind === 'prospector_tick' && j.status === 'running'),
    pool: {
      contacts: contactsEstimate,
      companies,
      inFocus: sum(focused, 'total'),
      refreshedAt: refreshMeta.at || null,
    },
    today: {
      audited: auditedToday,
      promoted: promotedToday,
      auditCap: state.dailyAuditCap,
      promoteCap: state.dailyPromoteCap,
    },
    statusCounts,
    value: { promoted: Number(value?.promoted || 0), ready: Number(value?.ready || 0) },
    funnel: {
      inFocus: sum(focused, 'total'),
      audited: sum(segments, 'audited'),
      qualified: sum(segments, 'qualified'),
      promoted: sum(segments, 'promoted'),
      contacted,
      won,
    },
    findings: (findingCounts.rows || []).map((r) => ({ key: r.key, count: Number(r.n) })),
    daily: (daily.rows || []).map((r) => ({ day: r.day, audited: Number(r.audited), promoted: Number(r.promoted) })),
    segments: segmentRows,
    industries: [...new Set(segments.map((s) => s.industry))].sort(),
    buckets: REVENUE_BUCKETS.map((b) => ({ key: b.key, label: b.label })),
  };
}
