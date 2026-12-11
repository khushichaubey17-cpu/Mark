import crypto from 'node:crypto';
import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';
import { publicFetch } from '../lib/publicFetch.js';
import { recordEvidence, recordSignal } from './leadGraph.js';
import { loadProviders } from '../lib/providers/registry.js';
import { recordUsage } from '../lib/providers/costEstimator.js';

/**
 * Computes content hash for material diff detection.
 */
export function computeMaterialHash(text) {
  if (!text) return '0'.repeat(64);
  const clean = String(text)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return crypto.createHash('sha256').update(clean).digest('hex');
}

/**
 * Checks whether a diff between old text and new text represents a material commercial signal.
 * Material signals include:
 * - Stated hiring / vendor search ("looking for", "rfp", "vendor", "agency", "developer")
 * - Expansion ("new location", "opening soon", "grand opening", "expanding")
 * - Technical migration ("redesign", "booking", "portal", "next.js", "shopify")
 */
export function detectMaterialChange(oldText = '', newText = '') {
  if (!newText || oldText === newText) {
    return { material: false, type: null, excerpt: null };
  }

  const intentRegex = /\b(looking for|need someone|hiring|seeking agency|rfp|vendor|tender)\b/i;
  const launchRegex = /\b(opening soon|grand opening|new branch|new location|coming soon|now open)\b/i;
  const techRegex = /\b(redesign|new website|booking online|online consultation|quote system)\b/i;

  if (intentRegex.test(newText) && !intentRegex.test(oldText)) {
    const match = newText.match(intentRegex);
    return {
      material: true,
      type: 'explicit_request',
      excerpt: newText.slice(Math.max(0, (match?.index || 0) - 50), (match?.index || 0) + 250),
    };
  }

  if (launchRegex.test(newText) && !launchRegex.test(oldText)) {
    const match = newText.match(launchRegex);
    return {
      material: true,
      type: 'opening_soon',
      excerpt: newText.slice(Math.max(0, (match?.index || 0) - 50), (match?.index || 0) + 250),
    };
  }

  if (techRegex.test(newText) && !techRegex.test(oldText)) {
    const match = newText.match(techRegex);
    return {
      material: true,
      type: 'website_change',
      excerpt: newText.slice(Math.max(0, (match?.index || 0) - 50), (match?.index || 0) + 250),
    };
  }

  return { material: false, type: null, excerpt: null };
}

/**
 * Schedules an account to be monitored on a cron interval.
 */
export async function scheduleWatchJob({
  accountId,
  sourceId = 'direct_web',
  intervalHours = 24,
  initialHash = null,
}) {
  if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 8760) throw new HttpError(400, 'Watch interval must be 1 to 8760 hours.');
  if (sourceId !== 'direct_web') throw new HttpError(400, 'Website monitoring supports the direct_web source only.');
  return knex.transaction(async trx => {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['watch:' + accountId + ':' + sourceId]);
  const existing = await trx('watch_jobs').where({ account_id: accountId, source_id: sourceId }).first();
  if (existing) {
    await trx('watch_jobs')
      .where('id', existing.id)
      .update({
        status: 'active',
        interval_hours: intervalHours,
        next_due: knex.raw("NOW() + (? * INTERVAL '1 hour')", [intervalHours]),
        updated_at: knex.fn.now(),
      });
    return trx('watch_jobs').where('id', existing.id).first();
  }

  const jobId = uid('wjob_');
  const record = {
    id: jobId,
    account_id: accountId,
    source_id: sourceId,
    next_due: knex.raw("NOW() + (? * INTERVAL '1 hour')", [intervalHours]),
    last_hash: initialHash,
    retry_count: 0,
    interval_hours: intervalHours,
    status: 'active',
    last_checked_at: null,
    created_at: knex.fn.now(),
    updated_at: knex.fn.now(),
  };

  await trx('watch_jobs').insert(record);
  return record;
  });
}

/**
 * Runs a sweep of all watch jobs that are currently due.
 * Uses conditional checks and SHA-256 material hashing to avoid unnecessary tokens/spend.
 */
export async function runWatcherSweep({ runId, tenantId, limit = 25 } = {}) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  const jobs = await knex('watch_jobs as w').join('accounts as a', 'a.id', 'w.account_id')
    .where({ 'a.tenant_id': tenantId, 'a.status': 'active', 'w.status': 'active' })
    .whereNot('a.warmth_state', 'Suppressed').where('w.next_due', '<=', knex.fn.now())
    .select('w.*', 'a.domain').orderBy('w.next_due').limit(limit);
  let checked = 0, materialChanges = 0;
  const warnings = [];
  for (const job of jobs) {
    const provider = (await loadProviders(true)).direct_crawlee;
    const run = await knex('runs').where({ id: runId, tenant_id: tenantId }).first();
    if (!provider?.enabled || run?.status !== 'running') break;
    const source = await knex('sources').where({ id: job.source_id, is_active: true, terms_status: 'ALLOW' }).first();
    if (!source || !job.domain) continue;
    try {
      // Claim one due check. Concurrent manual/scheduled runs cannot fetch it twice.
      const claimed = await knex('watch_jobs').where({ id: job.id, status: 'active' }).where('next_due', '<=', knex.fn.now())
        .update({ next_due: new Date(Date.now() + 3600000) });
      if (!claimed) continue;
      const headers = {};
      if (job.etag) headers['If-None-Match'] = job.etag;
      if (job.last_modified) headers['If-Modified-Since'] = job.last_modified;
      const target = `https://${job.domain}`;
      const response = await publicFetch(target, { headers });
      checked++;
      await recordUsage({ runId, providerId: 'direct_crawlee', stage: 'website_watch', quantity: 1, actualCost: 0 });
      if (response.status !== 304 && response.status !== 200) throw new Error(`Website returned HTTP ${response.status}.`);
      const updates = { last_checked_at: knex.fn.now(), next_due: new Date(Date.now() + job.interval_hours * 3600000), last_error: null, retry_count: 0, updated_at: knex.fn.now() };
      if (response.status === 200) {
        if (!/text\/(html|plain)/i.test(response.headers['content-type'] || '')) throw new Error('Unsupported page content type.');
        const content = response.text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100000);
        const hash = computeMaterialHash(content);
        // The first successful fetch establishes a baseline, not a new signal.
        if (job.last_content != null && job.last_hash !== hash) {
          const change = detectMaterialChange(job.last_content, content);
          if (change.material) {
            const evidence = await recordEvidence({ tenantId, url: response.url, excerpt: change.excerpt, provenance: { watch_job: job.id, kind: 'possible_change_needs_review' } });
            // A keyword detector cannot establish buying intent by itself.
            await recordSignal({ accountId: job.account_id, sourceId: job.source_id, type: 'website_change', confidence: 0.5, evidenceId: evidence.id,
              metadata: { suggested_type: change.type, needs_review: true, previous_hash: job.last_hash } });
            materialChanges++;
          }
        }
        Object.assign(updates, { last_hash: hash, last_content: content, etag: response.headers.etag || null, last_modified: response.headers['last-modified'] || null });
      }
      await knex('watch_jobs').where('id', job.id).update(updates);
    } catch (error) {
      warnings.push(`Watch check failed for ${job.domain}.`);
      await knex('watch_jobs').where('id', job.id).update({ retry_count: job.retry_count + 1, last_error: String(error.message).slice(0, 500),
        next_due: new Date(Date.now() + Math.min(86400000, 3600000 * 2 ** Math.min(job.retry_count, 5))), updated_at: knex.fn.now() });
    }
  }
  return { checked, materialChanges, warnings };
}
