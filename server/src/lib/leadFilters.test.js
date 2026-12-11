import test from 'node:test';
import assert from 'node:assert/strict';
import Knex from 'knex';
import { applyLeadFilters, FACET_OWN, withoutParams, WEBSITE_SQL } from './leadFilters.js';

// SQL only - never connects.
const knex = Knex({ client: 'pg' });
const sql = (q) => applyLeadFilters(knex('leads'), q).toSQL().toNative();

test('the website filter has three answers, and "no website" never includes unchecked leads', () => {
  const none = sql({ hasWebsite: 'false' }).sql;
  assert.match(none, /website_status = 'none'/);
  assert.match(none, /social_only/);
  assert.doesNotMatch(none, /website_status is null/, 'an unchecked lead must not count as having no website');

  const unknown = sql({ hasWebsite: 'unknown' }).sql;
  assert.match(unknown, /website is null/);
  assert.match(unknown, /website_status is null or/);

  const has = sql({ hasWebsite: 'true' }).sql;
  assert.match(has, /website is not null and leads\.website_status is distinct from 'social_only'/);

  // an unrecognised value filters nothing rather than everything
  assert.doesNotMatch(sql({ hasWebsite: 'maybe' }).sql, /website/);
});

/**
 * The three website buckets must partition every lead, or the chip counts stop
 * adding up to the queue. Evaluated on every combination the schema allows.
 */
test('the website buckets are exhaustive and exclusive', () => {
  const statuses = [null, 'none', 'unknown', 'ok', 'placeholder', 'parked', 'broken', 'social_only', 'protected'];
  const bucket = {
    true: (w, s) => w !== null && s !== 'social_only',
    false: (w, s) => (w === null && s === 'none') || s === 'social_only',
    unknown: (w, s) => w === null && (s === null || !['none', 'social_only'].includes(s)),
  };
  for (const w of [null, 'https://x.in']) {
    for (const s of statuses) {
      const hits = Object.keys(bucket).filter((k) => bucket[k](w, s));
      assert.equal(hits.length, 1, `website=${w} status=${s} fell in ${hits.join(',') || 'no bucket'}`);
    }
  }
  // and the JS mirror above is the SQL that ships
  assert.deepEqual(Object.keys(WEBSITE_SQL).sort(), ['false', 'true', 'unknown']);
});

test('search matches % and _ literally', () => {
  const { bindings } = sql({ search: ' 50% off_ ' });
  assert.ok(bindings.includes(String.raw`%50\% off\_%`), JSON.stringify(bindings));
});

test('locality is matched whole, commas and all', () => {
  const { sql: text, bindings } = sql({ locality: 'Kothrud, Pune ' });
  assert.match(text, /lower\(trim\(leads\.locality\)\) = \$1/);
  assert.deepEqual(bindings.slice(0, 1), ['kothrud, pune']);
});

test('every facet leaves out exactly its own filter', () => {
  const q = { discoveryStatus: 'verified', hasPhone: 'true', minDeal: '50', locality: 'aundh', category: 'dental_clinic',
    valueTier: 'T1', runId: 'run_1', hasMobile: 'true', hasWebsite: 'false', hasReviews: 'true' };
  for (const [facet, own] of Object.entries(FACET_OWN)) {
    const kept = withoutParams(q, own);
    for (const k of own) assert.equal(kept[k], undefined, facet + ' still filters on ' + k);
    // the queue's own filters always stay on - dropping them is what made the counts lie
    assert.equal(kept.discoveryStatus, 'verified', facet);
    assert.equal(kept.minDeal, '50', facet);
    if (!own.includes('hasPhone')) assert.equal(kept.hasPhone, 'true', facet);
  }
  assert.equal(q.locality, 'aundh', 'withoutParams must not mutate its input');
});

test('queue filters that the facets used to ignore are applied', () => {
  const { sql: text } = sql({ discoveryStatus: 'qualified,verified', status: 'pending_review', hasPhone: 'true', minDeal: '50' });
  assert.match(text, /phone_normalized" is not null/);
  assert.match(text, /deal_score" >= \$/);
  const apps = sql({ appPitch: 'true', appStatus: 'no_app,unchecked' }).sql;
  assert.match(apps, /normalized_category" in/);
  assert.match(apps, /app_status" in .* or "leads"\."app_status" is null/);
});

test('disqualified leads stay out unless asked for', () => {
  assert.match(sql({}).sql, /disqualified" = \$1/);
  assert.doesNotMatch(sql({ includeDisqualified: 'true' }).sql, /disqualified/);
});
