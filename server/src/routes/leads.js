import { Hono } from 'hono';
import knex from '../db/knex.js';
import { HttpError, uid, now, asObject, phoneInfo, countryFor, addDays } from '../lib/util.js';
import {
  moveStage, reviewLeads, autoAssign, assignOnly, logActivity, updateLeadFields, isSuppressed, setExclusion,
  resolveCandidate, recordInstagram, STAGES,
} from '../services/leads.js';
import { auditLead, rescoreLead, queueMapsEnrichment, queueSocialEnrichment, refreshStaleLeads, tenantCountry } from '../services/discovery.js';
import { enrichFromMaps, enrichSocialPresence } from '../services/enrichment.js';
import { checkApp, queueAppChecks, appCheckSummary } from '../services/appCheck.js';
import { appPitchLine, APP_STATUS_LABELS } from '../lib/appPresence.js';
import { enqueue } from '../lib/queue.js';
import { waLink, telLink, adLibraryLinks, whatsappNumber } from '../lib/wa.js';
import { gapsFrom } from '../lib/scoring.js';
import { recommendPackage, urgentIssue } from '../lib/deal.js';
import { EXCLUSION_LABELS } from '../lib/classify.js';
import { CATEGORIES, appGapOf } from '../lib/categories.js';
import { applyLeadFilters, FACET_OWN, withoutParams, WEBSITE_SQL, MOBILE_SQL } from '../lib/leadFilters.js';
import { recordProvenance, DISCOVERY_META } from '../services/lifecycle.js';

const app = new Hono();

/** category id -> affordability tier, known before a lead is ever scored */
const CATEGORY_TIER = new Map(CATEGORIES.map((c) => [c.id, c.tier]));
const CATEGORY_META = new Map(CATEGORIES.map((c) => [c.id, c]));

function baseQuery(c) {
  return knex('leads').where('leads.tenant_id', c.get('tenantId'));
}

/* ---------------------- listing ---------------------- */

/**
 * One endpoint drives both the review queue and the board. `status` separates
 * them: pending_review for the queue, approved for the board. The WHERE clauses
 * come from lib/leadFilters.js, shared with the count, the export and the facets.
 */
app.get('/', async (c) => {
  const q = c.req.query();
  let query = applyLeadFilters(
    baseQuery(c).leftJoin('users', 'leads.assigned_to', 'users.id').select('leads.*', 'users.name as assignee_name'),
    q
  );

  const limit = Math.min(Number(q.limit || 200), 500);

  if (q.sort === 'deal') {
    // The hot list: what can close this week, biggest first.
    query = query
      .orderBy('leads.deal_score', 'desc')
      .orderBy('leads.confidence', 'desc')
      .orderBy('leads.score', 'desc');
  } else if (q.sort === 'priority') {
    /**
     * Verification order.
     *
     * Sorting the verification queue by opportunity is useless: without review
     * counts every lead scores identically, so the list is arbitrary and a rep
     * has no reason to start anywhere. Order by what is actually known before
     * anyone does the work - what the category is worth, and whether we already
     * have a number to ring.
     */
     const t1 = CATEGORIES.filter((c) => c.tier === 'T1').map((c) => c.id);
     const t2 = CATEGORIES.filter((c) => c.tier === 'T2').map((c) => c.id);
     query = query
       .orderByRaw(
         'case when leads.normalized_category = any(?) then 0 ' +
         'when leads.normalized_category = any(?) then 1 else 2 end',
         [t1, t2]
       )
       .orderByRaw('case when leads.phone is not null then 0 else 1 end')
       .orderByRaw('case when leads.website is not null then 0 else 1 end')
       .orderBy('leads.confidence', 'desc')
       .orderBy('leads.name', 'asc');
  } else {
    const sort = q.sort === 'recent' ? 'leads.updated_at' : q.sort === 'due' ? 'leads.next_due_at' : 'leads.score';
    const dir = q.sort === 'due' ? 'asc' : 'desc';
    query = query.orderBy(sort, dir);
  }

  const [rows, sales] = await Promise.all([
    query.limit(limit).offset(Number(q.offset || 0)),
    salesContext(c.get('tenantId')),
  ]);

  return c.json(rows.map((r) => summarize(r, sales)));
});

/** What the tenant sells, for recommending a package per lead. Two small tables. */
async function salesContext(tenantId) {
  const [packages, catalog] = await Promise.all([
    knex('packages').where({ tenant_id: tenantId, active: true }).orderBy('sort_order'),
    knex('service_catalog').where({ tenant_id: tenantId, active: true }).select('name', 'gap_tags'),
  ]);
  return { packages, catalog };
}

function summarize(lead, sales = null) {
  const conf = lead.confidence_breakdown || {};
  const deal = asObject(lead.score_breakdown).deal || null;
  return {
    ...lead,
    gaps: gapsFrom(lead.score_breakdown).slice(0, 3),
    discoveryMeta: DISCOVERY_META[lead.discovery_status] || null,
    valueTier: CATEGORY_TIER.get(lead.normalized_category) || null,
    confidenceLevel: conf.level || null,
    missingData: (conf.missing || []).slice(0, 4).map((m) => m.label),
    candidates: lead.candidates || {},
    deal: deal
      ? {
          score: lead.deal_score ?? deal.score,
          band: deal.band,
          size: deal.size,
          pain: deal.pain,
          reach: deal.reach,
          reasons: deal.reasons || [],
          blockers: deal.blockers || [],
        }
      : null,
    pitch: urgentIssue(lead),
    app: appView(lead, sales),
    exclusionLabel: lead.exclusion && lead.exclusion !== 'none' ? EXCLUSION_LABELS[lead.exclusion] || lead.exclusion : null,
    package: sales ? recommendPackage(lead, sales.packages, sales.catalog) : null,
    links: {
      whatsapp: waLink(whatsappNumber(lead)),
      tel: telLink(lead.phone_normalized),
      ...adLibraryLinks(lead),
    },
  };
}

/** What the app check found, and what to say about it. Null until it has run. */
function appView(lead, sales) {
  const audit = asObject(lead.app_audit);
  if (!lead.app_status && !audit.checkedAt) return null;
  const prov = asObject(lead.field_provenance).app_status;
  return {
    status: lead.app_status || null,
    label: APP_STATUS_LABELS[lead.app_status] || 'Not settled yet',
    summary: audit.summary || null,
    checkedAt: audit.checkedAt || null,
    byPerson: Boolean(prov && prov.source === 'human'),
    apps: (audit.apps || []).slice(0, 3),
    possible: (audit.possible || []).slice(0, 3),
    checks: audit.checks || null,
    line: appPitchLine(lead),
    package: lead.app_status === 'no_app' && sales
      ? recommendPackage(lead, sales.packages, sales.catalog, { only: [appGapOf(lead.normalized_category)] })
      : null,
  };
}

/** Board payload: leads grouped by stage, plus per-column counts. */
app.get('/board', async (c) => {
  const q = c.req.query();
  let query = baseQuery(c)
    .leftJoin('users', 'leads.assigned_to', 'users.id')
    .select('leads.*', 'users.name as assignee_name')
    .where('leads.status', 'approved')
    .where('leads.discovery_status', 'qualified')
    .whereNotNull('leads.stage')
    .where('leads.disqualified', false);

  if (q.assignedTo === 'none') query = query.whereNull('leads.assigned_to');
  else if (q.assignedTo) query = query.where('leads.assigned_to', q.assignedTo);
  if (q.tier) query = query.whereIn('leads.tier', q.tier.split(','));
  if (q.search) query = query.whereILike('leads.name', '%' + q.search + '%');

  const [rows, sales] = await Promise.all([
    query.orderBy('leads.score', 'desc').limit(1000),
    salesContext(c.get('tenantId')),
  ]);

  const columns = {};
  for (const s of STAGES) columns[s] = [];
  for (const row of rows) {
    if (!row.stage) continue;   // belt and braces: the CHECK constraint already forbids this
    (columns[row.stage] ||= []).push(summarize(row, sales));
  }

  return c.json({
    columns,
    counts: Object.fromEntries(Object.entries(columns).map(([k, v]) => [k, v.length])),
    total: rows.length,
  });
});

/**
 * CSV export of whatever the current filters select.
 *
 * Shares applyLeadFilters with the list and the count, so what you export is
 * exactly what you were looking at. Streams the whole match, not a page - the
 * point of an export is to get everything.
 */
const CSV_COLUMNS = [
  'id', 'name', 'category', 'normalized_category', 'value_tier',
  'discovery_status', 'status', 'stage', 'assignee',
  'score', 'tier', 'confidence', 'confidence_level', 'deal_score', 'pitch',
  'review_count', 'rating', 'phone', 'phone_normalized', 'phone_type', 'email', 'website', 'website_status',
  'exclusion', 'exclusion_reason', 'app_status', 'app_summary', 'app_pitch',
  'ig_handle', 'ig_followers', 'li_followers', 'years_in_business', 'locations_count',
  'address', 'locality', 'region', 'postal_code', 'country_code', 'lat', 'lng',
  'external_source', 'external_id', 'google_place_id', 'maps_url',
  'disqualified', 'disqualify_reason', 'loss_reason', 'won_amount',
  'activity_count', 'next_due_at', 'last_activity_at',
  'verified_at', 'verified_by', 'run_id', 'created_at', 'updated_at',
  'gaps', 'missing_data',
];

/** RFC 4180: quote everything that could break a cell, double internal quotes. */
function csvCell(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // A leading =, +, - or @ is executed as a formula by Excel and Sheets.
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  if (/["\r\n,]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function leadsToCsv(rows) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const l of rows) {
    const conf = l.confidence_breakdown || {};
    const flat = {
      ...l,
      value_tier: CATEGORY_TIER.get(l.normalized_category) || '',
      confidence_level: conf.level || '',
      assignee: l.assignee_name || '',
      gaps: gapsFrom(l.score_breakdown).slice(0, 3).join(' | '),
      missing_data: (conf.missing || []).slice(0, 4).map((m) => m.label).join(' | '),
      pitch: urgentIssue(l) || '',
      app_summary: asObject(l.app_audit).summary || '',
      app_pitch: appPitchLine(l) || '',
    };
    lines.push(CSV_COLUMNS.map((c) => csvCell(flat[c])).join(','));
  }
  return lines.join('\r\n');
}

app.get('/export.csv', async (c) => {
  const q = c.req.query();
  const rows = await applyLeadFilters(
    baseQuery(c).leftJoin('users', 'leads.assigned_to', 'users.id')
      .select('leads.*', 'users.name as assignee_name'),
    q
  ).orderBy(q.sort === 'deal' ? 'leads.deal_score' : 'leads.score', 'desc').limit(Number(q.limit || 50000));

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const name = 'leads-' + (q.discoveryStatus || 'all') + '-' + stamp + '.csv';

  // BOM so Excel opens UTF-8 business names correctly instead of mojibake.
  return new Response('﻿' + leadsToCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="' + name + '"',
      'X-Row-Count': String(rows.length),
    },
  });
});

/** How many leads match the current filters, ignoring the page limit. */
app.get('/count', async (c) => {
  const row = await applyLeadFilters(baseQuery(c), c.req.query()).count('* as count').first();
  return c.json({ count: Number(row.count) });
});

/**
 * Every filter value that would actually return something, with counts.
 *
 * The caller sends everything it has applied - the queue's own filters and the
 * ones a person picked. Each facet is counted with all of them except its own
 * (lib/leadFilters.js FACET_OWN), so every number is exactly what picking that
 * option next would return, and the numbers narrow as filters are added.
 *
 * Counting with only part of the queue's filters once made "Close this week"
 * (92 leads) offer T1 475 and Has phone 807 - counts of a different, larger set.
 */
app.get('/facets', async (c) => {
  const q = c.req.query();
  // All nine counts on one connection, in one snapshot: a rep clicking through
  // chips must not take the whole pool from the worker's sweeps and heartbeats,
  // and every number should describe the same moment.
  const [localities, categories, tierRows, runs, phone, mobile, website, reviews, matching] = await knex.transaction(async (trx) => {
    await trx.raw('set transaction isolation level repeatable read read only');
    const base = () => trx('leads').where('leads.tenant_id', c.get('tenantId'));
    const scoped = (facet) => applyLeadFilters(base(), withoutParams(q, FACET_OWN[facet] || []));
    return Promise.all([
      scoped('localities')
        .whereNotNull('leads.locality')
        .whereRaw("trim(leads.locality) <> ''")
        // most common spelling wins the label, so "Pune" beats "PUNE" and "pune"
        .select(
          knex.raw('lower(trim(leads.locality)) as value'),
          knex.raw('mode() within group (order by leads.locality) as label')
        )
        .count('* as count')
        .groupBy('value')
        .orderBy('count', 'desc')
        .limit(60),

      scoped('categories')
        .whereNotNull('leads.normalized_category')
        .select('leads.normalized_category as value')
        .count('* as count')
        .groupBy('value')
        .orderBy('count', 'desc'),

      // Tiers are categories grouped by what they are worth, counted with the
      // category filter on and the tier filter off.
      scoped('tiers')
        .whereNotNull('leads.normalized_category')
        .select('leads.normalized_category as value')
        .count('* as count')
        .groupBy('value'),

      scoped('areas')
        .leftJoin('discovery_runs', 'leads.run_id', 'discovery_runs.id')
        .whereNotNull('leads.run_id')
        .select(
          'leads.run_id as value',
          'discovery_runs.area_label as label',
          'discovery_runs.created_at',
          'discovery_runs.categories',
          'discovery_runs.source'
        )
        .count('* as count')
        .groupBy('leads.run_id', 'discovery_runs.area_label', 'discovery_runs.created_at', 'discovery_runs.categories', 'discovery_runs.source')
        .orderByRaw('discovery_runs.created_at desc nulls last'),

      scoped('hasPhone').select(knex.raw('count(leads.phone_normalized)::int as yes')).first(),
      scoped('hasMobile').select(knex.raw('count(*) filter (where ' + MOBILE_SQL + ')::int as yes')).first(),
      scoped('hasWebsite').select(
        knex.raw('count(*) filter (where ' + WEBSITE_SQL.true + ')::int as yes'),
        knex.raw('count(*) filter (where ' + WEBSITE_SQL.false + ')::int as no'),
        knex.raw('count(*) filter (where ' + WEBSITE_SQL.unknown + ')::int as unknown')
      ).first(),
      scoped('hasReviews').select(
        knex.raw('count(leads.review_count)::int as yes'),
        knex.raw('(count(*) - count(leads.review_count))::int as no')
      ).first(),
      applyLeadFilters(base(), q).count('* as count').first(),
    ]);
  });

  const describe = (r) => {
    const meta = CATEGORY_META.get(r.value);
    return {
      value: r.value,
      label: meta ? meta.label : r.value.replace(/_/g, ' '),
      tier: meta ? meta.tier : null,
      group: meta ? meta.group : null,
      count: Number(r.count),
    };
  };

  const tierCount = { T1: 0, T2: 0, T3: 0 };
  for (const r of tierRows) {
    const tier = CATEGORY_META.get(r.value)?.tier;
    if (tier && tierCount[tier] != null) tierCount[tier] += Number(r.count);
  }

  return c.json({
    matching: Number(matching.count),
    localities: localities.map((r) => ({ value: r.value, label: r.label, count: Number(r.count) })),
    categories: categories.map(describe),
    tiers: Object.entries(tierCount).map(([value, count]) => ({ value, count })),
    areas: runs.map((r) => ({
      value: r.value,
      label: r.label || 'Untitled sweep',
      createdAt: r.created_at || null,
      categories: Array.isArray(r.categories) ? r.categories : [],
      source: r.source || null,
      count: Number(r.count),
    })),
    // What each "Already known" chip would return if switched on next.
    chips: {
      hasPhone: { true: phone.yes },
      hasMobile: { true: mobile.yes },
      hasWebsite: { true: website.yes, false: website.no, unknown: website.unknown },
      hasReviews: { true: reviews.yes, false: reviews.no },
    },
  });
});

/* ---------------------- single lead ---------------------- */

app.get('/:id', async (c) => {
  const tenantId = c.get('tenantId');
  // Join users here too, or the drawer shows a blank owner on every lead.
  const lead = await knex('leads')
    .leftJoin('users', 'leads.assigned_to', 'users.id')
    .where('leads.id', c.req.param('id'))
    .andWhere('leads.tenant_id', tenantId)
    .select('leads.*', 'users.name as assignee_name')
    .first();
  if (!lead) throw new HttpError(404, 'Lead not found');

  const [activities, history, suggestions, proposals, suppressed, sales] = await Promise.all([
    knex('activities').where({ lead_id: lead.id }).orderBy('occurred_at', 'desc').limit(50),
    knex('lead_stage_history').where({ lead_id: lead.id }).orderBy('at', 'desc').limit(50),
    knex('ai_suggestions').where({ lead_id: lead.id }).orderBy('created_at', 'desc').limit(20),
    knex('proposals').where({ lead_id: lead.id }).orderBy('created_at', 'desc'),
    isSuppressed(tenantId, lead),
    salesContext(tenantId),
  ]);

  return c.json({
    ...summarize(lead, sales),
    activities,
    history,
    proposals,
    suppressed,
    suggestions: suggestions.map((s) => ({
      id: s.id, kind: s.kind, action: s.action, fallback: s.fallback,
      model: s.model, createdAt: s.created_at,
    })),
  });
});

app.patch('/:id', async (c) => {
  const lead = await updateLeadFields({
    tenantId: c.get('tenantId'),
    leadId: c.req.param('id'),
    patch: await c.req.json(),
    userId: c.get('userId'),
  });
  return c.json(summarize(lead));
});

app.post('/:id/rescore', async (c) => {
  const r = await rescoreLead(c.req.param('id'));
  if (!r) throw new HttpError(404, 'Lead not found');
  return c.json(r);
});

app.post('/:id/audit', async (c) => {
  const lead = await knex('leads').where({ id: c.req.param('id'), tenant_id: c.get('tenantId') }).first();
  if (!lead) throw new HttpError(404, 'Lead not found');
  if (!lead.website) throw new HttpError(409, 'No website on this lead to audit.');
  const r = await auditLead({ leadId: lead.id, withPageSpeed: c.req.query('pagespeed') === 'true' });
  return c.json(r);
});

/**
 * Human verification of an AI-suggested lead.
 *
 * Leads discovered by the model arrive disqualified on purpose. This is the
 * gate: a person opened Google Maps, confirmed the business is real, and typed
 * in the phone number. Only then can it reach a board and be called.
 */
app.post('/:id/verify', async (c) => {
  const tenantId = c.get('tenantId');
  const leadId = c.req.param('id');
  const b = await c.req.json().catch(() => ({}));

  const lead = await knex('leads').where({ id: leadId, tenant_id: tenantId }).first();
  if (!lead) throw new HttpError(404, 'Lead not found');

  if (b.exists === false) {
    await knex('leads').where({ id: leadId }).update({
      status: 'rejected',
      stage: null,
      discovery_status: 'rejected',
      disqualified: true,
      disqualify_reason: 'A person checked and this business does not exist',
      verified_at: now(),
      verified_by: c.get('userId'),
      updated_at: now(),
    });
    return c.json({ ok: true, verified: false, message: 'Marked as not real. It will not come back in future sweeps.' });
  }

  if (!b.phone) {
    throw new HttpError(
      409,
      'Add the phone number you found on Maps. Verifying without one leaves the rep nothing to call.'
    );
  }
  const typed = phoneInfo(b.phone, countryFor(lead, await tenantCountry(tenantId)));
  if (!typed.valid) {
    throw new HttpError(400, 'That phone number cannot be dialled: ' + typed.reason + '. Copy it from Maps with the area code.');
  }

  const patch = {};
  for (const k of ['name', 'phone', 'website', 'address', 'locality', 'rating', 'review_count', 'ig_followers', 'years_in_business']) {
    if (b[k] !== undefined && b[k] !== '') patch[k] = b[k];
  }
  // "I looked and there is no website" is real information, and fast verify
  // sends it. It used to be dropped right here.
  if (b.website_status === 'none' && !patch.website) patch.website_status = 'none';

  await updateLeadFields({ tenantId, leadId, patch, userId: c.get('userId') });

  // Mark identity as human-confirmed, then let the lifecycle decide whether
  // that is now enough to qualify. Verification establishes existence; it does
  // not on its own make a lead worth calling.
  const fresh = await knex('leads').where({ id: leadId }).first();
  const prov = recordProvenance(fresh.field_provenance, Object.keys(patch), {
    source: 'human',
    method: 'human_maps_check',
    by: c.get('userId'),
    confidence: 'high',
  });
  prov.verification = { by: c.get('userId'), at: now(), method: 'human_maps_check' };

  await knex('leads').where({ id: leadId }).update({
    field_provenance: JSON.stringify(prov),
    // Someone looked at the listing and it was trading. That is the same fact
    // the Places API reports as businessStatus.
    business_status: fresh.business_status || 'OPERATIONAL',
    verified_at: now(),
    verified_by: c.get('userId'),
    fields_refreshed_at: now(),
    updated_at: now(),
  });

  // Audit any website they supplied straight away - it is the difference
  // between "they told us a URL" and "we fetched it and it answered".
  const withSite = await knex('leads').where({ id: leadId }).first('website', 'website_status');
  if (withSite.website && !['ok', 'placeholder', 'parked', 'broken', 'protected', 'social_only'].includes(withSite.website_status)) {
    await auditLead({ leadId });
  }

  const evaluation = await rescoreLead(leadId);
  const updated = await knex('leads').where({ id: leadId }).first();

  return c.json({
    ok: true,
    verified: true,
    lead: summarize(updated),
    score: evaluation,
    message:
      evaluation.discovery_status === 'qualified'
        ? 'Verified and qualified. It is now in the review queue.'
        : 'Verified, but ' + (evaluation.disqualify_reason || 'not qualified yet') +
          ' Fill in what is missing to push it through.',
  });
});

/* ---------------------- stage + review ---------------------- */

app.post('/:id/stage', async (c) => {
  const b = await c.req.json();
  const lead = await moveStage({
    tenantId: c.get('tenantId'),
    leadId: c.req.param('id'),
    toStage: b.stage,
    userId: c.get('userId'),
    reason: b.reason,
    lossReason: b.lossReason,
    proposal: b.proposal,
  });
  return c.json(summarize(lead));
});

app.post('/review', async (c) => {
  const b = await c.req.json();
  if (!Array.isArray(b.ids) || !b.ids.length) throw new HttpError(400, 'ids is required');
  const r = await reviewLeads({
    tenantId: c.get('tenantId'),
    ids: b.ids,
    decision: b.decision,
    userId: c.get('userId'),
    assignTo: b.assignTo,
  });
  return c.json(r);
});

app.post('/assign', async (c) => {
  const b = await c.req.json();
  if (!Array.isArray(b.ids) || !b.ids.length) throw new HttpError(400, 'ids is required');

  if (b.auto) {
    return c.json(await autoAssign({ tenantId: c.get('tenantId'), ids: b.ids }));
  }
  if (!b.userId) throw new HttpError(400, 'userId is required unless auto is true');

  // Assigning is not approving. A lead reaches the board through the review
  // queue and nowhere else.
  const r = await assignOnly({
    tenantId: c.get('tenantId'),
    ids: b.ids,
    userId: b.userId,
  });
  return c.json(r);
});

/* ---------------------- activities ---------------------- */

app.post('/:id/activities', async (c) => {
  const b = await c.req.json();
  if (!b.type) throw new HttpError(400, 'type is required');
  const activity = await logActivity({
    tenantId: c.get('tenantId'),
    leadId: c.req.param('id'),
    userId: c.get('userId'),
    type: b.type,
    channel: b.channel,
    body: b.body,
    outcome: b.outcome,
    extracted: b.extracted,
    nextDueAt: b.nextDueAt,
  });
  return c.json(activity, 201);
});

/* ---------------------- do not contact ---------------------- */

app.post('/:id/dnc', async (c) => {
  const tenantId = c.get('tenantId');
  const lead = await knex('leads').where({ id: c.req.param('id'), tenant_id: tenantId }).first();
  if (!lead) throw new HttpError(404, 'Lead not found');
  const b = await c.req.json().catch(() => ({}));

  await knex('dnc').insert({
    id: 'dnc_' + lead.id,
    tenant_id: tenantId,
    phone_normalized: lead.phone_normalized,
    email: lead.email,
    reason: b.reason || 'Requested by the business',
    created_at: now(),
  }).onConflict('id').merge();

  // status 'rejected' with stage 'failed' breaks the rule that a lead with a
  // stage is an approved one, so this used to fail on every lead. In the
  // pipeline it is a lost deal; outside it, a rejected lead.
  const inPipeline = lead.status === 'approved' && lead.stage;
  if (inPipeline) {
    await knex.transaction(async (trx) => {
      await trx('leads').where({ id: lead.id }).update({
        stage: 'failed', loss_reason: 'not_interested', next_due_at: null, updated_at: now(),
      });
      await trx('lead_stage_history').insert({
        id: uid('sh_'),
        tenant_id: tenantId,
        lead_id: lead.id,
        from_stage: lead.stage,
        to_stage: 'failed',
        by_user: c.get('userId') || null,
        reason: 'Do not contact: ' + (b.reason || 'Requested by the business'),
        at: now(),
      });
    });
  } else {
    await knex('leads').where({ id: lead.id }).update({
      status: 'rejected',
      stage: null,
      discovery_status: 'rejected',
      disqualified: true,
      disqualify_reason: 'On the do-not-contact list',
      assigned_to: null,
      updated_at: now(),
    });
  }
  await rescoreLead(lead.id);

  return c.json({ ok: true, message: lead.name + ' will not be contacted again.' });
});

/* ---------------------- enrichment and exclusion ---------------------- */

/** Look leads up on Google Maps in the background: reviews, rating, phone, status. */
app.post('/enrich-maps', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const r = await queueMapsEnrichment({
    tenantId: c.get('tenantId'),
    ids: Array.isArray(b.ids) ? b.ids : null,
    limit: Math.min(Number(b.limit || 100), 1000),
    onlyMissing: b.onlyMissing !== false,
  });
  if (!r.available) {
    throw new HttpError(409, 'Google Maps lookup needs LLM_PROVIDER=gemini and a GEMINI_API_KEY with Maps grounding enabled.');
  }
  return c.json({
    queued: r.queued,
    note: r.queued
      ? 'One Maps lookup per lead, running in the background - high-ticket categories first.'
      : 'Nothing to look up: these already have review counts, were checked in the last 30 days, or are excluded.',
  });
});

app.post('/:id/enrich-maps', async (c) => {
  const lead = await knex('leads').where({ id: c.req.param('id'), tenant_id: c.get('tenantId') }).first('id');
  if (!lead) throw new HttpError(404, 'Lead not found');
  return c.json(await enrichFromMaps({ leadId: lead.id, force: true }));
});

/**
 * Social presence for one lead, by the best route available - Instagram's API
 * when there is a handle and a token, Google search otherwise. The old
 * Instagram-only path answers the same way so nothing that calls it breaks.
 */
async function socialLookup(c) {
  const lead = await knex('leads').where({ id: c.req.param('id'), tenant_id: c.get('tenantId') }).first('id');
  if (!lead) throw new HttpError(404, 'Lead not found');
  return c.json(await enrichSocialPresence({ leadId: lead.id, force: true }));
}
app.post('/:id/enrich-social', socialLookup);
app.post('/:id/enrich-instagram', socialLookup);

/** Instagram numbers a person read off Google or the profile: pasted text or typed values. */
app.post('/:id/instagram', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const lead = await recordInstagram({
    tenantId: c.get('tenantId'),
    leadId: c.req.param('id'),
    text: b.text,
    handle: b.handle,
    followers: b.followers,
    posts: b.posts,
    lastPostAt: b.lastPostAt,
    userId: c.get('userId'),
  });
  return c.json(summarize(lead));
});

app.post('/enrich-social', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const r = await queueSocialEnrichment({
    tenantId: c.get('tenantId'),
    ids: Array.isArray(b.ids) ? b.ids : null,
    limit: Math.min(Number(b.limit || 100), 500),
    onlyMissing: b.onlyMissing !== false,
  });
  return c.json({
    queued: r.queued,
    available: r.available,
    note: !r.available
      ? 'Social lookup is off: set GEMINI_API_KEY, or META_GRAPH_TOKEN and INSTAGRAM_BUSINESS_ID.'
      : r.queued
        ? 'Social presence lookups queued, best prospects first.'
        : 'Nothing to look up: these leads already have follower counts, were checked in the last 14 days, or are excluded.',
  });
});

/** Where the schools and coaching classes stand: how many have no app, how many are unchecked. */
app.get('/apps/summary', async (c) => c.json(await appCheckSummary(c.get('tenantId'))));

/**
 * Queue app checks: the selection, or the best unchecked schools and coaching
 * classes. Each is a free look at their site and the App Store plus one billed
 * Google Play search.
 */
app.post('/app-check', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const r = await queueAppChecks({
    tenantId: c.get('tenantId'),
    ids: Array.isArray(b.ids) ? b.ids : null,
    limit: Math.min(Number(b.limit || 100), 500),
    refresh: b.refresh === true,
  });
  return c.json({
    queued: r.queued,
    available: r.available,
    note: !r.available
      ? 'The app check needs web search: OPENAI_API_KEY with LLM_PROVIDER=openai, or a working GEMINI_API_KEY.'
      : r.queued
        ? 'App checks queued, best prospects first - about 15 seconds each.'
        : 'Nothing to check: these were checked in the last 30 days, a person already answered, or they are excluded.',
  });
});

app.post('/:id/app-check', async (c) => {
  const lead = await knex('leads').where({ id: c.req.param('id'), tenant_id: c.get('tenantId') }).first('id');
  if (!lead) throw new HttpError(404, 'Lead not found');
  const r = await checkApp({ leadId: lead.id, force: true });
  const fresh = await knex('leads').where({ id: lead.id }).first();
  return c.json({ ...r, lead: summarize(fresh) });
});

/** Accept or dismiss a value a lookup found but left for a person to confirm. */
app.post('/:id/candidates/:field', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const lead = await resolveCandidate({
    tenantId: c.get('tenantId'),
    leadId: c.req.param('id'),
    field: c.req.param('field'),
    accept: b.accept !== false,
    userId: c.get('userId'),
  });
  return c.json(summarize(lead));
});

/** A person's call: "this is not a chain", or "this is not a prospect". */
app.post('/:id/exclusion', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const r = await setExclusion({
    tenantId: c.get('tenantId'),
    leadId: c.req.param('id'),
    exclusion: b.exclusion,
    reason: b.reason,
    userId: c.get('userId'),
  });
  return c.json(summarize(r.lead));
});

/* ---------------------- bulk refresh ---------------------- */

/**
 * Re-run the auditor over every lead with a website. Needed after the auditor
 * learns a new signal - existing audit blobs are snapshots and do not
 * retroactively grow new fields.
 */
app.post('/reaudit', async (c) => {
  const tenantId = c.get('tenantId');
  const q = c.req.query();

  let sel = knex('leads').where({ tenant_id: tenantId }).whereNotNull('website');
  if (q.status) sel = sel.whereIn('website_status', q.status.split(','));

  const rows = await sel.limit(Number(q.limit || 500)).select('id');
  for (const r of rows) {
    await enqueue({ tenantId, kind: 'audit_lead', payload: { leadId: r.id } });
  }
  return c.json({
    queued: rows.length,
    note: 'Running in the background. PageSpeed makes each one take a few seconds.',
  });
});

/** Turn the addresses Maps gave us into coordinates. */
app.post('/geocode', async (c) => {
  const tenantId = c.get('tenantId');
  const rows = await knex('leads')
    .where({ tenant_id: tenantId })
    .whereNull('lat')
    .whereNotNull('address')
    .limit(Number(c.req.query('limit') || 200))
    .select('id');

  for (const r of rows) {
    await enqueue({ tenantId, kind: 'geocode_lead', payload: { leadId: r.id }, priority: 180 });
  }
  return c.json({
    queued: rows.length,
    note: 'One per second - Nominatim policy. Roughly ' + Math.ceil(rows.length * 1.2) + 's.',
  });
});

/**
 * Google's 30-day cache limit is a term, not a suggestion. Google-sourced
 * fields are looked up again; website audits older than a month are redone.
 *
 * The old version re-audited websites and never moved stale_after, so it
 * queued the same 200 leads every time it ran.
 */
app.post('/refresh-stale', async (c) => {
  const tenantId = c.get('tenantId');
  const google = await refreshStaleLeads({ tenantId, limit: 200 });

  const cutoff = addDays(now(), -30);
  const audits = await knex('leads')
    .where({ tenant_id: tenantId })
    .whereNotNull('website')
    .andWhere((qb) => qb.whereNull('exclusion').orWhere('exclusion', 'none'))
    .andWhere((qb) =>
      qb.whereRaw("(website_audit->>'checkedAt') IS NULL").orWhereRaw("(website_audit->>'checkedAt') < ?", [cutoff])
    )
    .limit(200)
    .select('id');
  for (const l of audits) {
    await enqueue({ tenantId, kind: 'audit_lead', payload: { leadId: l.id } });
  }
  return c.json({ staleGoogleData: google.staleCount, mapsLookupsQueued: google.queued, auditsQueued: audits.length });
});

export default app;
