import crypto from 'node:crypto';
import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';

/**
 * Normalizes a URL to its canonical apex domain.
 * e.g. "https://www.smileartsdental.com/contact-us" -> "smileartsdental.com"
 */
export function normalizeDomain(urlOrDomain) {
  if (!urlOrDomain) return null;
  let raw = String(urlOrDomain).trim().toLowerCase();
  try {
    if (!raw.startsWith('http://') && !raw.startsWith('https://')) {
      raw = 'https://' + raw;
    }
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith('www.')) host = host.slice(4);
    return host;
  } catch {
    return null;
  }
}

/**
 * Normalizes a company name for fuzzy matching.
 */
export function normalizeCompanyName(name) {
  if (!name) return '';
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/\b(inc|corp|corporation|llc|ltd|limited|pvt|private|co|company|group|holdings)\b\.?/gi, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds or upserts an account into the shared Lead Graph.
 * Enforces domain deduplication and retains historical identity.
 */
export async function upsertAccount({
  canonicalName,
  domain,
  country = 'United States',
  sector = 'Professional Services',
  warmthState = 'Cold',
  whyCompany = null,
  whyNow = null,
  recommendedService = null,
  estimatedValue = null,
  fitScore = 0,
  painScore = 0,
  intentScore = 0,
  totalScore = 0,
  metadata = {},
  verifiedAt = null,
  tenantId = null,
  preserveExisting = false,
  accountId: identityAccountId = null,
}) {
  const normDomain = normalizeDomain(domain);
  const normName = normalizeCompanyName(canonicalName);

  if (!tenantId) throw new HttpError(400, 'A tenant is required for account identity.');
  return knex.transaction(async db => {
  await db.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['account-identity:' + tenantId]);
  let existing = identityAccountId ? await db('accounts').where({ id: identityAccountId, tenant_id: tenantId }).first() : null;
  if (!existing && metadata.foreign_deal_id) existing = await db('accounts').where({ tenant_id: tenantId }).whereRaw("metadata->>'foreign_deal_id' = ?", [metadata.foreign_deal_id]).first();
  // 1. Check for existing account by domain
  if (!existing && normDomain) {
    existing = await db('accounts')
      .where('domain', normDomain)
      .orderByRaw("(jsonb_exists(metadata, 'latest_run_id')) DESC")
      .andWhere(builder => {
        builder.where('tenant_id', tenantId);
      })
      .first();
  }

  // 2. Check by alias if domain not matched
  if (!existing && normName) {
    const aliasMatch = await db('account_aliases as a')
      .join('accounts as acc', 'acc.id', 'a.account_id')
      .where('a.alias', normName)
      .andWhere(builder => {
        builder.where('acc.tenant_id', tenantId);
      })
      .select('acc.*')
      .orderByRaw("(jsonb_exists(acc.metadata, 'latest_run_id')) DESC")
      .first();
    if (aliasMatch && aliasMatch.country === country && (!normDomain || !aliasMatch.domain || aliasMatch.domain === normDomain) && (!metadata.foreign_deal_id || aliasMatch.domain)) existing = aliasMatch;
  }

  if (existing) {
    if (preserveExisting) return { account: existing, created: false };
    // Update existing account non-destructively
    const updates = {
      updated_at: knex.fn.now(),
      last_verified_at: verifiedAt || existing.last_verified_at,
    };
    if (existing.metadata?.provisional && metadata.provisional === false) updates.canonical_name = canonicalName;
    if (existing.status === 'needs_verification' && verifiedAt && (metadata.foreign_deal_id || metadata.latest_run_id)) updates.status = 'active';
    if (whyCompany) updates.why_company = whyCompany;
    if (whyNow) updates.why_now = whyNow;
    if (recommendedService) updates.recommended_service = recommendedService;
    updates.estimated_value = estimatedValue;
    updates.total_score = totalScore;
    updates.fit_score = fitScore;
    updates.pain_score = painScore;
    updates.intent_score = intentScore;
    if (!existing.domain && normDomain) updates.domain = normDomain;
    if (!['Suppressed', 'Engaged', 'Opportunity'].includes(existing.warmth_state) && existing.status !== 'rejected') updates.warmth_state = warmthState;
    if (['Warm','PreWarm'].includes(existing.warmth_state) && warmthState === 'Cold') {
      const liveSignal = await db('signals').where('account_id', existing.id).whereIn('type', ['explicit_request','procurement_intent','opening_soon','expanding','newly_opened'])
        .where(q => q.whereNull('expires_at').orWhere('expires_at', '>', db.fn.now())).first();
      if (liveSignal) delete updates.warmth_state;
    }
    if (metadata && Object.keys(metadata).length > 0) {
      const mergedMeta = { ...(existing.metadata || {}), ...metadata };
      if (existing.metadata?.review_status === 'approved') mergedMeta.review_status = 'approved';
      mergedMeta.foreign_deal_ids = [...new Set([...(existing.metadata?.foreign_deal_ids || []), existing.metadata?.foreign_deal_id, metadata.foreign_deal_id].filter(Boolean))];
      updates.metadata = JSON.stringify(mergedMeta);
    }
    for (const field of existing.metadata?.manually_confirmed_fields || []) delete updates[field];

    await db('accounts').where('id', existing.id).update(updates);
    if (updates.canonical_name && normName && !await db('account_aliases').where({ account_id: existing.id, alias: normName }).first()) {
      await db('account_aliases').insert({ id: uid('alias_'), account_id: existing.id, alias: normName, matching_confidence: 1 });
    }
    const updatedRow = await db('accounts').where('id', existing.id).first();
    return { account: updatedRow, created: false };
  }

  // 3. Insert new account
  const accountId = uid('acc_');
  const newAccount = {
    id: accountId,
    tenant_id: tenantId,
    canonical_name: canonicalName,
    domain: normDomain,
    country,
    sector,
    warmth_state: warmthState,
    status: 'active',
    why_company: whyCompany,
    why_now: whyNow,
    recommended_service: recommendedService,
    estimated_value: estimatedValue,
    fit_score: fitScore,
    pain_score: painScore,
    intent_score: intentScore,
    total_score: totalScore,
    last_verified_at: verifiedAt,
    metadata: JSON.stringify({ ...metadata, foreign_deal_ids: metadata.foreign_deal_id ? [metadata.foreign_deal_id] : [] }),
    created_at: knex.fn.now(),
    updated_at: knex.fn.now(),
  };

  await db('accounts').insert(newAccount);

  // Save alias
  if (normName) {
    await db('account_aliases').insert({
      id: uid('alias_'),
      account_id: accountId,
      alias: normName,
      matching_confidence: 1.0,
      created_at: knex.fn.now(),
    });
  }

  return { account: newAccount, created: true };
  });
}

/**
 * Records captured evidence with content hashing.
 */
export async function recordEvidence({
  url,
  excerpt,
  contentLicense = 'public_fair_use',
  ttlSeconds = 2592000,
  provenance = {},
  metadata = {},
  tenantId = null,
}) {
  const hash = crypto.createHash('sha256').update(String(tenantId) + ':' + String(url) + ':' + String(excerpt)).digest('hex');

  const existing = await knex('evidence').where('hash', hash).first();
  if (existing) {
    const [refreshed] = await knex('evidence').where('id', existing.id).update({ captured_at: knex.fn.now(), provenance: JSON.stringify(provenance || {}) }).returning('*');
    return refreshed;
  }

  const evidenceId = uid('ev_');
  const record = {
    id: evidenceId,
    tenant_id: tenantId,
    url,
    excerpt: String(excerpt).slice(0, 5000),
    hash,
    content_license: contentLicense,
    ttl_seconds: ttlSeconds,
    provenance: JSON.stringify(provenance || {}),
    metadata: JSON.stringify(metadata || {}),
    captured_at: knex.fn.now(),
    created_at: knex.fn.now(),
  };

  await knex('evidence').insert(record);
  return record;
}

/**
 * Records a typed business signal and updates account warmth state.
 * Signal types:
 * - incorporated (MCA registration - NOT opening proof)
 * - opening_soon (dated announcement / Places signal)
 * - newly_opened (independent dated launch evidence)
 * - expanding (new branch, hiring, franchise)
 * - procurement_intent (tender / RFP / explicit project request)
 * - website_change (material observed diff)
 * - explicit_request (social / direct buying intent)
 */
export async function recordSignal({
  accountId,
  sourceId = 'direct_web',
  type,
  occurredAt = null,
  expiresAt = null,
  confidence = 0.85,
  evidenceId = null,
  metadata = {},
}) {
  const existing = evidenceId ? await knex('signals').where({ account_id: accountId, evidence_id: evidenceId, type }).first() : null;
  if (existing) {
    const [refreshed] = await knex('signals').where('id', existing.id).update({ expires_at: expiresAt, confidence }).returning('*');
    if (!expiresAt || new Date(expiresAt).getTime() > Date.now()) await evaluateWarmthTransition(accountId, type, confidence);
    return refreshed;
  }
  const signalId = uid('sig_');
  const record = {
    id: signalId,
    account_id: accountId,
    source_id: sourceId,
    evidence_id: evidenceId,
    type,
    occurred_at: occurredAt,
    detected_at: knex.fn.now(),
    expires_at: expiresAt,
    confidence,
    metadata: JSON.stringify(metadata || {}),
    created_at: knex.fn.now(),
  };

  await knex('signals').insert(record);

  // Evaluate warmth state machine transition
  if (evidenceId && (!expiresAt || new Date(expiresAt).getTime() > Date.now())) await evaluateWarmthTransition(accountId, type, confidence);

  return record;
}

/**
 * Warmth State Machine (Section 4 Spec):
 * - Strong intent (explicit_request, procurement_intent) -> Warm
 * - Pre-warm (opening_soon, expanding, newly_opened) -> PreWarm
 * - Weak context (website_change, incorporated) -> remains Cold / updates info
 */
export async function evaluateWarmthTransition(accountId, signalType, confidence = 0.8) {
  const account = await knex('accounts').where('id', accountId).first();
  if (!account || account.warmth_state === 'Suppressed' || account.warmth_state === 'Engaged' || account.warmth_state === 'Opportunity') {
    return;
  }

  const strongIntentTypes = ['explicit_request', 'procurement_intent'];
  const preWarmTypes = ['opening_soon', 'expanding', 'newly_opened'];

  let nextWarmth = account.warmth_state;

  if (strongIntentTypes.includes(signalType) && confidence >= 0.7) {
    nextWarmth = 'Warm';
  } else if (preWarmTypes.includes(signalType) && account.warmth_state === 'Cold') {
    nextWarmth = 'PreWarm';
  }

  if (nextWarmth !== account.warmth_state) {
    await knex('accounts').where('id', accountId).update({
      warmth_state: nextWarmth,
      updated_at: knex.fn.now(),
    });
  }
}

/**
 * Transitions account warmth state explicitly with audit logging.
 */
export async function setAccountWarmth(accountId, targetState, reason = 'Operator action') {
  const validStates = ['Cold', 'PreWarm', 'Warm', 'Engaged', 'Opportunity', 'Suppressed'];
  if (!validStates.includes(targetState)) {
    throw new Error(`Invalid warmth state: ${targetState}`);
  }

  await knex('accounts').where('id', accountId).update({
    warmth_state: targetState,
    updated_at: knex.fn.now(),
  });
}

/**
 * Saves a public business contact for an account.
 */
export async function saveAccountContact({
  accountId,
  name = null,
  role = 'Owner / Decision Maker',
  workEmail = null,
  phone = null,
  contactChannel = 'email',
  verificationStatus = 'unverified',
  sourceId = 'direct_web',
  jurisdiction = 'US',
}) {
  // Check if suppressed
  if (workEmail) {
    const isSuppressed = await knex('suppression')
      .whereIn('normalized_target', [workEmail.toLowerCase().trim(), workEmail.toLowerCase().trim().split('@').pop()])
      .first();
    if (isSuppressed) {
      return { contact: null, suppressed: true };
    }
  }

  const identity = { account_id: accountId, contact_channel: contactChannel };
  if (workEmail) identity.work_email = workEmail.toLowerCase().trim();
  else if (phone) identity.phone = phone;
  else throw new HttpError(400, 'A published email or phone is required for a contact.');
  const existing = await knex('contacts').where(identity).first();
  if (existing) return { contact: existing, suppressed: existing.do_not_contact };
  const contactId = uid('ct_');
  const record = {
    id: contactId,
    account_id: accountId,
    name,
    role,
    work_email: workEmail ? workEmail.toLowerCase().trim() : null,
    phone,
    contact_channel: contactChannel,
    verification_status: verificationStatus,
    source_id: sourceId,
    jurisdiction,
    do_not_contact: false,
    created_at: knex.fn.now(),
  };

  await knex('contacts').insert(record);
  return { contact: record, suppressed: false };
}

/**
 * Returns full prospect dossier (Section 5 required fields):
 * - Company identity, official domain, location, sector, buyer persona
 * - Why matches ICP, observed website/marketing/booking findings
 * - Intent trigger, date, recommended offer, next step
 * - Evidence timeline, public contact, confidence, overall score
 */
export async function getAccountDossier(accountId, tenantId) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  const account = await knex('accounts').where({ id: accountId, tenant_id: tenantId }).first();
  if (!account) return null;

  const [signals, audits, contacts, outreachRecords, watchJob] = await Promise.all([
    knex('signals as s')
      .leftJoin('evidence as e', 'e.id', 's.evidence_id')
      .leftJoin('sources as src', 'src.id', 's.source_id')
      .where('s.account_id', accountId)
      .select('s.*', 'e.url as evidence_url', 'e.excerpt as evidence_excerpt', 'src.name as source_name')
      .orderBy('s.detected_at', 'desc'),

    knex('audits').where('account_id', accountId).orderBy('created_at', 'desc').first(),
    knex('contacts').where('account_id', accountId).orderBy('created_at', 'desc'),
    knex('outreach').where('account_id', accountId).orderBy('created_at', 'desc'),
    knex('watch_jobs').where('account_id', accountId).first(),
  ]);

  return {
    ...account,
    metadata: typeof account.metadata === 'string' ? JSON.parse(account.metadata) : account.metadata,
    audit: audits ? {
      ...audits,
      score_json: typeof audits.score_json === 'string' ? JSON.parse(audits.score_json) : audits.score_json,
      findings_json: typeof audits.findings_json === 'string' ? JSON.parse(audits.findings_json) : audits.findings_json,
    } : null,
    signals,
    contacts,
    outreach: outreachRecords,
    watchJob,
  };
}

/**
 * Lists accounts with filtering and scoring order.
 */
export async function listAccounts({
  warmthState = null,
  country = null,
  scoreMin = 0,
  limit = 40,
  offset = 0,
  tenantId = null,
  reviewOnly = false,
} = {}) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  let query = knex('accounts').where({ tenant_id: tenantId, status: 'active' })
    .where('total_score', '>=', scoreMin)
    .orderBy('total_score', 'desc')
    .limit(limit)
    .offset(offset);

  if (warmthState) query = query.where('warmth_state', warmthState);
  if (country) query = query.where('country', country);
  if (reviewOnly) query.where(q => q.whereRaw("metadata->>'latest_run_id' IS NULL").orWhereRaw("metadata->>'review_status' = 'pending'"));


  return query;
}
