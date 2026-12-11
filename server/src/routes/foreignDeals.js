import { Hono } from 'hono';
import knex from '../db/knex.js';
import { normalizeSourceUrl } from '../lib/opportunities/config.js';
import { queueForeignDealsSync } from '../lib/foreignDeals/worker.js';
import { HttpError, asObject } from '../lib/util.js';
import {
  assignForeignDealToRep,
  getForeignDealsMetrics,
  getWeeklyDigest,
  evaluateCandidateDeal,
  visibleDeals,
} from '../services/foreignDeals.js';

const app = new Hono();
app.use('*', async (c, next) => {
  if (c.req.method !== 'GET') {
    const user = await knex('users').where({ id: c.get('userId'), tenant_id: c.get('tenantId'), active: true }).first();
    if (!user || !['admin', 'team_lead'].includes(user.role)) throw new HttpError(403, 'This action requires an authorized operator.');
  }
  await next();
});

/**
 * GET /api/foreign-deals
 * List foreign deals with filtering, pagination, and strategies.
 */
app.get('/', async (c) => {
  const q = c.req.query();
  const tenantId = c.get('tenantId');

  let query = knex('foreign_deals as fd')
    .leftJoin('foreign_deal_strategies as s', 's.deal_id', 'fd.id')
    .select(
      'fd.*',
      's.id as strategy_id',
      's.positioning_angle',
      's.recommended_tech_stack',
      's.recommended_price_quote',
      's.suggested_timeline',
      's.outreach_cold_email',
      's.outreach_direct_message',
      's.outreach_proposal_cover',
      's.identified_objections'
    );

  if (tenantId) {
    query.where((builder) => {
      builder.where('fd.tenant_id', tenantId).orWhereNull('fd.tenant_id');
    });
  }

  // Filter: Country
  if (q.country && q.country !== 'all') {
    query.whereILike('fd.country', `%${q.country}%`);
  }

  // Filter: Service Category
  if (q.category && q.category !== 'all') {
    query.whereILike('fd.service_category', `%${q.category}%`);
  }

  // Filter: Platform / Channel
  if (q.platform && q.platform !== 'all') {
    query.where('fd.source_platform', q.platform);
  }

  // Filter: Min Score
  if (q.minScore !== undefined && q.minScore !== '' && q.minScore !== 'all') {
    const minS = parseInt(q.minScore, 10);
    if (!Number.isNaN(minS)) {
      query.where('fd.deal_score', '>=', minS);
    }
  }

  // Filter: Status
  if (q.status && q.status !== 'all') {
    query.where('fd.status', q.status);
  } else if (!q.status) {
    // Default to QUALIFIED and ASSIGNED_TO_SALES for the primary board view
    query.whereIn('fd.status', ['QUALIFIED', 'ASSIGNED_TO_SALES']);
  }

  // Filter: Freshness
  if (q.freshness) {
    if (q.freshness === '24h') {
      query.whereRaw("fd.source_published_at >= NOW() - INTERVAL '24 hours'");
    } else if (q.freshness === '72h') {
      query.whereRaw("fd.source_published_at >= NOW() - INTERVAL '72 hours'");
    } else if (q.freshness === '7d') {
      query.whereRaw("fd.source_published_at >= NOW() - INTERVAL '7 days'");
    }
  }

  // Sorting
  if (q.sort === 'recent') {
    query.orderBy('fd.source_published_at', 'desc').orderBy('fd.deal_score', 'desc');
  } else {
    query.orderBy('fd.deal_score', 'desc').orderBy('fd.source_published_at', 'desc');
  }

  const limit = Math.min(Number(q.limit || 50), 100);
  const offset = Number(q.offset || 0);

  const rows = await query.limit(limit).offset(offset);

  const formatted = rows.map((r) => ({
    id: r.id,
    sourcePlatform: r.source_platform,
    sourceUrl: normalizeSourceUrl(r.source_url),
    externalId: r.external_id,
    authorHandle: r.author_handle,
    authorName: r.author_name,
    projectTitle: r.project_title,
    clientName: r.client_name,
    companyName: r.company_name,
    companyWebsite: r.company_website,
    country: r.country,
    detectedTimezone: r.detected_timezone,
    contactEmail: r.contact_email,
    contactUrl: r.contact_url,
    rawRequirement: r.raw_requirement,
    sanitizedDescription: r.sanitized_description,
    serviceCategory: r.service_category,
    isBudgetDisclosed: r.is_budget_disclosed,
    disclosedBudget: r.disclosed_budget ? Number(r.disclosed_budget) : null,
    estimatedBudgetMin: r.estimated_budget_min ? Number(r.estimated_budget_min) : null,
    estimatedBudgetMax: r.estimated_budget_max ? Number(r.estimated_budget_max) : null,
    currency: r.currency || 'USD',
    dealScore: r.deal_score,
    scoreBreakdown: asObject(r.score_breakdown),
    status: r.status,
    rejectionReason: r.rejection_reason,
    lunaExecutionTrace: asObject(r.luna_execution_trace),
    sourcePublishedAt: r.source_published_at,
    lastVerifiedAt: r.last_verified_at,
    createdAt: r.created_at,
    strategy: r.strategy_id ? {
      id: r.strategy_id,
      positioningAngle: r.positioning_angle,
      recommendedTechStack: asObject(r.recommended_tech_stack),
      recommendedPriceQuote: r.recommended_price_quote,
      suggestedTimeline: r.suggested_timeline,
      outreachColdEmail: r.outreach_cold_email,
      outreachDirectMessage: r.outreach_direct_message,
      outreachProposalCover: r.outreach_proposal_cover,
      identifiedObjections: asObject(r.identified_objections),
    } : null,
  }));

  return c.json(formatted);
});

/**
 * GET /api/foreign-deals/metrics
 * Returns metric cards summary.
 */
app.get('/metrics', async (c) => {
  const tenantId = c.get('tenantId');
  const metrics = await getForeignDealsMetrics({ tenantId });
  return c.json(metrics);
});

/**
 * GET /api/foreign-deals/weekly-digest
 * Returns Weekly Digest (top 3 qualified deals in last 7 days).
 */
app.get('/weekly-digest', async (c) => {
  const tenantId = c.get('tenantId');
  const digest = await getWeeklyDigest({ tenantId });
  return c.json(digest);
});

/**
 * GET /api/foreign-deals/:id
 * Returns complete deal dossier including verified facts, inferred estimates,
 * score rubric breakdown, strategy assets, and audit logs.
 */
app.get('/:id', async (c) => {
  const id = c.req.param('id');
  const deal = await visibleDeals(knex('foreign_deals').where('id', id), c.get('tenantId')).first();
  if (!deal) throw new HttpError(404, 'Foreign deal not found');

  const [strategy, auditLogs] = await Promise.all([
    knex('foreign_deal_strategies').where('deal_id', id).first(),
    knex('foreign_deal_audit_logs').where('deal_id', id).orderBy('created_at', 'desc'),
  ]);

  return c.json({
    ...deal,
    source_url: normalizeSourceUrl(deal.source_url),
    score_breakdown: asObject(deal.score_breakdown),
    luna_execution_trace: asObject(deal.luna_execution_trace),
    strategy: strategy ? {
      ...strategy,
      recommended_tech_stack: asObject(strategy.recommended_tech_stack),
      identified_objections: asObject(strategy.identified_objections),
    } : null,
    audit_logs: auditLogs,
  });
});

/**
 * POST /api/foreign-deals/sync
 * Manually triggers "Run Sync Now ↻".
 */
app.post('/sync', async (c) => {
  const tenantId = c.get('tenantId');
  const jobId = await queueForeignDealsSync(tenantId);
  return c.json({ ok: true, jobId, queued: true }, 202);
});

/**
 * POST /api/foreign-deals/:id/assign
 * 1-Click Assignment to Sales Rep -> Atomically syncs with Tanz LeadAI CRM stage.
 */
app.get('/sync/:jobId', async c => {
  const job = await knex('jobs').where({ id: c.req.param('jobId'), tenant_id: c.get('tenantId'), kind: 'foreign_deals' }).first();
  if (!job) throw new HttpError(404, 'Sync not found');
  return c.json({ status: job.status, summary: asObject(job.payload)?.summary || null, error: job.error || null });
});

app.post('/:id/assign', async (c) => {
  const dealId = c.req.param('id');
  const tenantId = c.get('tenantId');
  const body = await c.req.json().catch(() => ({}));
  const repId = body.repId || c.get('userId');

  if (!repId) {
    throw new HttpError(400, 'Sales representative (repId) is required for assignment');
  }

  const result = await assignForeignDealToRep({
    dealId,
    repId,
    tenantId,
    notes: body.notes || '',
  });

  return c.json({ ok: true, ...result });
});

/**
 * POST /api/foreign-deals/:id/rescore
 * Re-evaluates deal through Stage 1 & Stage 2.
 */
app.post('/:id/rescore', async (c) => {
  const dealId = c.req.param('id');
  const tenantId = c.get('tenantId');
  const deal = await visibleDeals(knex('foreign_deals').where('id', dealId), tenantId).first();
  if (!deal) throw new HttpError(404, 'Foreign deal not found');

  // Re-run evaluation
  const res = await evaluateCandidateDeal({
    externalId: deal.external_id,
    authorHandle: deal.author_handle,
    authorName: deal.author_name,
    companyName: deal.company_name,
    companyWebsite: deal.company_website,
    clientName: deal.client_name,
    contactEmail: deal.contact_email,
    contactUrl: deal.contact_url,
    isBudgetDisclosed: deal.is_budget_disclosed,
    estimatedBudgetMin: deal.estimated_budget_min,
    estimatedBudgetMax: deal.estimated_budget_max,
    currency: deal.currency,
    sourcePlatform: deal.source_platform,
    sourceUrl: deal.source_url,
    projectTitle: deal.project_title,
    rawRequirement: deal.raw_requirement,
    sanitizedDescription: deal.sanitized_description,
    country: deal.country,
    disclosedBudget: deal.disclosed_budget,
    serviceCategory: deal.service_category,
    sourcePublishedAt: deal.source_published_at,
  }, { tenantId: deal.tenant_id, force: true });

  return c.json({ ok: true, ...res });
});

export default app;
