import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';
import { upsertAccount, recordEvidence, recordSignal, saveAccountContact } from './leadGraph.js';

/**
 * 100-Point Engine C Scoring Rubric (Section 5 Spec):
 * - ICP Fit: 0-30
 * - Verifiable Pain / Opportunity: 0-25
 * - Buying Intent / Timing: 0-25
 * - Buyer Match / Reachability: 0-10
 * - Evidence Freshness: 0-10
 */
export function scoreInternationalCandidate({
  country = 'Unknown',
  sector = 'Specialized Local Service',
  hasOnlineBooking = false,
  observedPainPoints = [],
  intentText = '',
  hasExplicitRequest = false,
  disclosedBudget = null,
  contactAvailable = false,
  publishedDaysAgo = null,
} = {}) {
  // 1. ICP Fit (0-30)
  let icpFit = 15;
  if (/^(united states(?: of america)?|usa|us)$/i.test(country.trim())) icpFit += 10;
  if (/dental|medspa|clinic|hvac|legal|consulting|contractor|home services/i.test(sector)) icpFit += 5;

  // 2. Verifiable Pain (0-25)
  let painScore = 0;
  if (observedPainPoints.length >= 3) painScore = 25;
  else if (observedPainPoints.length >= 2) painScore = 20;
  else if (observedPainPoints.length >= 1) painScore = 15;

  // 3. Buying Intent / Timing (0-25)
  let intentScore = 0;
  if (hasExplicitRequest) {
    intentScore = 25;
  } else if (/seeking|looking for|need someone|hiring|rfp|rebuild|revamp|redesign/i.test(intentText)) {
    intentScore = 20;
  } else if (disclosedBudget && disclosedBudget >= 5000) {
    intentScore = 18;
  }

  // 4. Buyer Reachability (0-10)
  let reachabilityScore = 0;
  if (contactAvailable) reachabilityScore = 10;

  // 5. Evidence Freshness (0-10)
  let freshnessScore = 0;
  if (Number.isFinite(publishedDaysAgo) && publishedDaysAgo >= 0 && publishedDaysAgo <= 1) freshnessScore = 10;
  else if (Number.isFinite(publishedDaysAgo) && publishedDaysAgo >= 0 && publishedDaysAgo <= 3) freshnessScore = 8;
  else if (Number.isFinite(publishedDaysAgo) && publishedDaysAgo >= 0 && publishedDaysAgo <= 7) freshnessScore = 6;

  const totalScore = Math.min(100, icpFit + painScore + intentScore + reachabilityScore + freshnessScore);

  return {
    icpFit,
    painScore,
    intentScore,
    reachabilityScore,
    freshnessScore,
    totalScore,
    isQualified: totalScore >= 70,
    isWarm: hasExplicitRequest === true, // Warm requires strong intent signal
  };
}

/**
 * Runs Engine C Discovery (Dual-Lane: ICP-First & Intent-First).
 */
export async function runEngineCDiscovery({
  runId,
  tenantId,
  maxCandidates = 25,
  targetMarket = 'United States',
} = {}) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  // Reuse evidence already verified by Foreign Deals. This step does not crawl,
  // infer budgets, invent contacts, or incur additional model/tool charges.
  const query = knex('foreign_deals')
    .where({ tenant_id: tenantId, status: 'QUALIFIED' })
    .where('last_verified_at', '>=', new Date(Date.now() - 86400000))
    .orderBy('deal_score', 'desc');
  if (targetMarket === 'United States') {
    query.whereRaw("lower(trim(country)) in ('united states', 'united states of america', 'usa', 'us')");
  } else {
    const aliases = { 'United Kingdom': ['united kingdom', 'uk', 'gb', 'great britain', 'britain'], Canada: ['canada', 'ca'], Australia: ['australia', 'au'] };
    query.whereIn(knex.raw('lower(trim(country))'), aliases[targetMarket] || [targetMarket.toLowerCase()]);
  }
  const deals = await query.limit(maxCandidates);
  const opportunities = [];
  for (const deal of deals) {
    if (runId) {
      const run = await knex('runs').where({ id: runId, tenant_id: tenantId }).first();
      if (run?.status !== 'running') break;
    }
    const breakdown = typeof deal.score_breakdown === 'string'
      ? JSON.parse(deal.score_breakdown) : deal.score_breakdown || {};
    const research = breakdown.__research;
    if (breakdown.__fallback || !research?.grounded || research.actionable !== true || !research.sources?.length) continue;
    const source = await knex('sources').where({ id: 'foreign_deals_verified', is_active: true, terms_status: 'ALLOW' }).first();
    if (!source) throw new HttpError(409, 'Verified Foreign Deals import is disabled.');
    const { account } = await upsertAccount({
      canonicalName: deal.company_name || deal.client_name || deal.author_name || deal.project_title,
      domain: deal.company_website,
      country: deal.country,
      sector: deal.service_category,
      warmthState: 'Warm',
      whyCompany: deal.project_title,
      whyNow: research.summary || null,
      recommendedService: deal.service_category,
      estimatedValue: deal.is_budget_disclosed ? deal.disclosed_budget : null,
      totalScore: deal.deal_score,
      verifiedAt: deal.last_verified_at,
      metadata: { source_url: deal.source_url, source_platform: deal.source_platform, foreign_deal_id: deal.id, currency: deal.currency, source_published_at: deal.source_published_at },
      tenantId,
    });
    const evidence = await recordEvidence({
      url: deal.source_url,
      tenantId,
      excerpt: deal.sanitized_description || deal.raw_requirement || deal.project_title,
      provenance: { foreign_deal_id: deal.id, verified_at: deal.last_verified_at, sources: research.sources },
    });
    await recordSignal({ accountId: account.id, sourceId: source.id, type: 'explicit_request', evidenceId: evidence.id,
      occurredAt: deal.source_published_at, expiresAt: new Date(new Date(deal.last_verified_at).getTime() + 86400000), confidence: 0.9 });
    if (deal.contact_email) {
      await saveAccountContact({ accountId: account.id, name: deal.client_name || deal.author_name,
        workEmail: deal.contact_email, sourceId: source.id, jurisdiction: deal.country, verificationStatus: 'unverified' });
    }
    const priorAudit = await knex('audits').where({ account_id: account.id, model_version: 'foreign-deals-import' })
      .where('created_at', '>=', deal.last_verified_at).first();
    if (!priorAudit) await knex('audits').insert({ id: uid('aud_'), account_id: account.id,
      score_json: JSON.stringify({ totalScore: deal.deal_score }), findings_json: JSON.stringify([research.summary].filter(Boolean)),
      recommended_offer: deal.service_category, model_version: 'foreign-deals-import' });
    opportunities.push({ accountId: account.id, dealId: deal.id, company: account.canonical_name, domain: account.domain,
      scores: { totalScore: deal.deal_score, isQualified: true }, recommendedOffer: deal.service_category,
      budget: deal.is_budget_disclosed ? deal.disclosed_budget : null, currency: deal.currency, sourceUrl: deal.source_url });
  }
  return opportunities;
}
