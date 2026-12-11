import { CATEGORIES, APP_PITCH_IDS } from './categories.js';

/**
 * Query parameters -> WHERE clauses, for every screen that lists, counts,
 * exports or facets leads.
 *
 * One implementation on purpose. The list and the count drifted apart once and
 * the UI confidently reported the wrong number of results; the facet counts
 * drifted the same way later, counting a different set of leads from the one
 * the table showed.
 */

/**
 * The three answers to "do they have a website", kept apart the way the scorer
 * keeps them apart. A missing website is not "no website": nobody may have
 * looked. Scoring the two the same was the biggest source of false positives in
 * the product, and the filter repeated it.
 *
 * Exhaustive and exclusive, so the three chip counts add up to the queue.
 */
export const WEBSITE_SQL = {
  // a site of their own (a social page standing in for one does not count)
  true: "leads.website is not null and leads.website_status is distinct from 'social_only'",
  // confirmed none, or only a social page - the easiest thing to sell
  false: "(leads.website is null and leads.website_status = 'none') or leads.website_status = 'social_only'",
  // no site on record and nobody has confirmed there is none
  unknown: "leads.website is null and (leads.website_status is null or leads.website_status not in ('none', 'social_only'))",
};

/** Reachable on WhatsApp today: a mobile on file, or the WhatsApp number their own site publishes. */
export const MOBILE_SQL = "leads.phone_type = 'mobile' or leads.website_audit->'contact'->>'whatsapp' is not null";

const list = (v) => String(v).split(',').map((s) => s.trim()).filter(Boolean);

export function applyLeadFilters(query, q) {
  if (q.status) query = query.whereIn('leads.status', list(q.status));
  if (q.discoveryStatus) query = query.whereIn('leads.discovery_status', list(q.discoveryStatus));
  if (q.minConfidence) query = query.where('leads.confidence', '>=', Number(q.minConfidence));
  if (q.stage) query = query.whereIn('leads.stage', list(q.stage));
  if (q.tier) query = query.whereIn('leads.tier', list(q.tier));
  if (q.assignedTo) query = query.where('leads.assigned_to', q.assignedTo);
  if (q.runId) query = query.where('leads.run_id', q.runId);
  if (q.category) query = query.whereIn('leads.normalized_category', list(q.category));
  if (q.minScore) query = query.where('leads.score', '>=', Number(q.minScore));
  if (q.maxConfidence) query = query.where('leads.confidence', '<=', Number(q.maxConfidence));

  // Locality is free text typed by whoever mapped the business, so "Pune",
  // "pune" and "PUNE" are three different strings for one place. Match on the
  // normalised form or the filter is useless.
  // Matched as one exact value, not a comma-separated list: real localities
  // contain commas ("Kothrud, Pune"), so splitting on them silently turned one
  // filter into two wrong ones.
  if (q.locality) {
    query = query.whereRaw('lower(trim(leads.locality)) = ?', [q.locality.trim().toLowerCase()]);
  }

  if (q.valueTier) {
    const wanted = list(q.valueTier);
    const ids = CATEGORIES.filter((cat) => wanted.includes(cat.tier)).map((cat) => cat.id);
    query = query.whereIn('leads.normalized_category', ids.length ? ids : ['__none__']);
  }

  // "What do we already have" - the fastest way to find the leads worth a rep's
  // fifteen seconds before anyone has enriched anything.
  if (q.hasPhone === 'true') query = query.whereNotNull('leads.phone_normalized');
  if (q.hasPhone === 'false') query = query.whereNull('leads.phone_normalized');
  if (q.hasMobile === 'true') query = query.whereRaw('(' + MOBILE_SQL + ')');
  if (q.phoneType) query = query.whereIn('leads.phone_type', list(q.phoneType));
  if (q.minDeal) query = query.where('leads.deal_score', '>=', Number(q.minDeal));
  if (q.exclusion === 'any') query = query.whereNotNull('leads.exclusion').whereNot('leads.exclusion', 'none');
  else if (q.exclusion) query = query.whereIn('leads.exclusion', list(q.exclusion));
  if (WEBSITE_SQL[q.hasWebsite]) query = query.whereRaw('(' + WEBSITE_SQL[q.hasWebsite] + ')');
  // Schools, colleges, coaching classes and preschools, by what the app check found.
  if (q.appPitch === 'true') query = query.whereIn('leads.normalized_category', APP_PITCH_IDS);
  if (q.appStatus) {
    const wanted = list(q.appStatus);
    const real = wanted.filter((s) => s !== 'unchecked');
    query = query.where((qb) => {
      if (real.length) qb.whereIn('leads.app_status', real);
      if (wanted.includes('unchecked')) qb.orWhereNull('leads.app_status');
    });
  }
  if (q.hasReviews === 'true') query = query.whereNotNull('leads.review_count');
  if (q.hasReviews === 'false') query = query.whereNull('leads.review_count');
  if (q.assigned === 'false') query = query.whereNull('leads.assigned_to');
  if (q.includeDisqualified !== 'true') query = query.where('leads.disqualified', false);
  if (q.search) {
    // % and _ are wildcards to ILIKE; a name like "50% off" must match literally.
    const term = '%' + String(q.search).trim().replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
    query = query.where((qb) =>
      qb.whereILike('leads.name', term).orWhereILike('leads.address', term)
    );
  }
  if (q.dueBefore) query = query.where('leads.next_due_at', '<', q.dueBefore);
  // explicit selection, used by "Export N selected"
  if (q.ids) query = query.whereIn('leads.id', list(q.ids));

  return query;
}

/**
 * The parameters each facet leaves out when it counts.
 *
 * A facet counted with its own filter applied can only ever show the option
 * already picked; counted with nothing applied it offers options that come back
 * empty. Every other filter stays on, so each number is exactly what picking
 * that option next would return.
 */
export const FACET_OWN = {
  localities: ['locality'],
  categories: ['category'],
  tiers: ['valueTier'],
  areas: ['runId'],
  hasPhone: ['hasPhone'],
  hasMobile: ['hasMobile'],
  hasWebsite: ['hasWebsite'],
  hasReviews: ['hasReviews'],
};

/** A copy of the query parameters without the given keys. */
export function withoutParams(q, keys) {
  const out = { ...q };
  for (const k of keys) delete out[k];
  return out;
}
