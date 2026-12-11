import knex from '../db/knex.js';
import { registerHandler } from '../lib/queue.js';
import { runForeignDealsDiscovery } from './foreignDeals.js';
import { runEngineCDiscovery } from './engineC.js';
import { runWatcherSweep } from './engineB.js';
import { meteredCall, inferencePrice, stopRun } from '../lib/providers/metered.js';
import { discoverWithBrightData } from '../lib/providers/brightdata.js';
import { uid } from '../lib/util.js';
import { isMock, geminiSearchAvailable } from '../lib/llm.js';
import { searchLiveOpportunities } from '../lib/foreignDeals/searchDiscovery.js';
import { executeOpportunityRun } from './opportunityRuns.js';
import { monitorTick } from './monitors.js';

export async function executePlatformRun(runId, tenantId, job = null) {
  const previous = await knex('runs').where({ id: runId, tenant_id: tenantId }).first();
  if (previous?.engine === 'legion_search' && previous.status === 'running') {
    await knex('runs').where({ id: runId, tenant_id: tenantId, status: 'running' }).update({ status: 'failed',
      stats_json: knex.raw("stats_json || ?::jsonb", [JSON.stringify({ error: 'Worker interrupted this charged run. Review retained results and start a new run explicitly; automatic replay is disabled.' })]), updated_at: knex.fn.now() });
    throw stopRun('Interrupted charged run requires an explicit restart.');
  }
  const changed = await knex('runs').where({ id: runId, tenant_id: tenantId }).whereIn('status', ['queued', 'running'])
    .update({ status: 'running', updated_at: knex.fn.now() });
  if (!changed) return;
  const run = await knex('runs').where({ id: runId, tenant_id: tenantId }).first();
  const config = typeof run.config_json === 'string' ? JSON.parse(run.config_json) : run.config_json;
  const stats = typeof run.stats_json === 'string' ? JSON.parse(run.stats_json) : run.stats_json || {};
  const ownsJob = async () => !job || !!await knex('jobs').where({ id: job.id, worker_id: job.worker_id, status: 'running' }).first();
  const active = async () => await ownsJob() && (await knex('runs').where({ id: runId, tenant_id: tenantId }).first())?.status === 'running';
  let latestSummary;
  let progressWrites = Promise.resolve();
  const progress = summary => {
    latestSummary = summary;
    progressWrites = progressWrites.then(() => knex('runs').where({ id: runId, tenant_id: tenantId, status: 'running' }).update({
    candidates_found: summary.totalDiscovered || 0, candidates_qualified: summary.qualified || 0,
    stats_json: JSON.stringify({ ...stats, summary }), updated_at: knex.fn.now(),
  }));
    return progressWrites;
  };
  try {
    let results, summary;
    if (run.engine === 'legion_search') {
      const output = await executeOpportunityRun(run, { active });
      await knex('runs').where({ id: runId, tenant_id: tenantId, status: 'running' }).update({ status: 'completed',
        candidates_found: output.summary.totalDiscovered, candidates_qualified: output.summary.qualified,
        stats_json: JSON.stringify({ ...stats, ...output }), updated_at: knex.fn.now() });
      return;
    } else if (run.engine === 'engine_b_watcher') {
      summary = await runWatcherSweep({ runId, tenantId, limit: config.targetCandidates });
      results = [summary];
    } else {
      if (isMock() || !geminiSearchAvailable()) throw stopRun('Configure a working OpenAI or Gemini research provider before international discovery.', 503);
      const queries = config.queries?.length ? config.queries : [
        `"looking for an agency" "${config.targetMarket}" website`,
        `"seeking developer" "${config.targetMarket}" SaaS project`,
        `"RFP" "${config.targetMarket}" website development`,
      ];
      if (!await active()) return;
      const runStage = async (stage, call) => {
        if (!await active()) throw stopRun('Run cancelled or worker ownership changed.');
        const result = await meteredCall({ runId, stage,
        providerId: ['verification', 'discovery'].includes(stage) ? 'llm_research' : 'llm_reasoning',
        reserveUsd: Number(process.env.FOREIGN_DEALS_STAGE_RESERVE_USD ?? 0.25), call, price: inferencePrice });
        if (!await active()) throw stopRun('Run cancelled or worker ownership changed.');
        return result;
      };
      const extraCandidates = config.enablePaidSerp
        ? await discoverWithBrightData({ runId, queries, market: config.targetMarket })
        : await searchLiveOpportunities({ market: config.targetMarket, queries: config.queries || [], runStage });
      if (!await active()) return;
      summary = await runForeignDealsDiscovery({ tenantId, maxCandidates: config.targetCandidates,
        extraCandidates, runStage, onProgress: progress, shouldContinue: active });
      if (!await active()) return;
      if (summary.passedToLLM > 0 && summary.qualified + summary.rejected + summary.pending === 0) throw stopRun('Qualification failed for all candidates. Check model settings and run warnings.');
      results = await runEngineCDiscovery({ runId, tenantId, maxCandidates: config.targetCandidates, targetMarket: config.targetMarket });
    }
    await knex('runs').where({ id: runId, tenant_id: tenantId, status: 'running' }).update({
      status: 'completed', stats_json: JSON.stringify({ ...stats, summary, results }),
      candidates_found: summary.totalDiscovered ?? summary.checked ?? results.length,
      candidates_qualified: results.length, updated_at: knex.fn.now(),
    });
  } catch (error) {
    if (!await ownsJob()) return;
    await knex('runs').where({ id: runId, tenant_id: tenantId, status: 'running' }).update({
      status: 'failed', stats_json: JSON.stringify({ ...stats, summary: latestSummary, error: error.stopRun ? error.message : 'Discovery failed. Check provider configuration and retry.' }), updated_at: knex.fn.now(),
    });
    if (run.monitor_id) await knex('monitors').where({ id: run.monitor_id, tenant_id: tenantId }).update({
      last_error: error.stopRun ? error.message : 'Run failed. Open its activity and provider ledger.',
      ...(error.stopRun && /budget|allowance|cap/i.test(error.message) ? { status: 'paused' } : {}), updated_at: knex.fn.now() });
    // Durable queue retry must be explicit for a charged discovery run.
    error.retryable = false;
    throw error;
  }
}

registerHandler('platform_run', async ({ runId, tenantId }, job) => {
  // A stale worker that no longer owns its job cannot start new work.
  if (!await knex('jobs').where({ id: job.id, worker_id: job.worker_id, status: 'running' }).first()) throw stopRun('Job ownership changed.');
  await executePlatformRun(runId, tenantId, job);
});

let timer;
export function startPlatformScheduler() {
  if (timer) return;
  const tick = async () => {
    await monitorTick();
    const directEnabled = (await knex('providers').where({ id: 'direct_crawlee' }).first())?.enabled;
    const tenants = directEnabled ? await knex('tenants').select('id') : [];
    for (const { id: tenantId } of tenants) {
      await knex.transaction(async trx => {
        await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['platform-run:' + tenantId]);
        const active = await trx('runs').where({ tenant_id: tenantId }).whereIn('status', ['queued', 'running']).first();
        if (active) return;
        const due = await trx('watch_jobs as w').join('accounts as a', 'a.id', 'w.account_id')
          .where({ 'a.tenant_id': tenantId, 'a.status': 'active', 'w.status': 'active' }).whereNot('a.warmth_state', 'Suppressed')
          .where('w.next_due', '<=', trx.fn.now()).first();
        if (!due) return;
        const runId = uid('lrun_');
        await trx('runs').insert({ id: runId, tenant_id: tenantId, engine: 'engine_b_watcher', status: 'queued', hard_cap: 0,
          config_json: JSON.stringify({ targetCandidates: 25 }) });
        await trx('jobs').insert({ id: uid('job_'), tenant_id: tenantId, kind: 'platform_run', status: 'queued', priority: 60,
          payload: JSON.stringify({ runId, tenantId }) });
      });
    }
    // Expired intent cannot remain warm forever. Preserve operator-managed deals.
    await knex('accounts as a').whereIn('warmth_state', ['Warm', 'PreWarm'])
      .whereExists(knex('signals as s').whereRaw('s.account_id = a.id').whereNotNull('s.expires_at'))
      .whereNotExists(knex('signals as s').whereRaw('s.account_id = a.id').where(q => q.whereNull('s.expires_at').orWhere('s.expires_at', '>', knex.fn.now())))
      .update({ warmth_state: 'Cold', updated_at: knex.fn.now() });
  };
  timer = setInterval(() => tick().catch(e => console.warn('[platform] scheduler failed:', e.message)), 60000);
  timer.unref?.();
}
export function stopPlatformScheduler() { clearInterval(timer); timer = null; }
