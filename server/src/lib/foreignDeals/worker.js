import knex from '../../db/knex.js';
import { uid, now } from '../util.js';
import { registerHandler } from '../queue.js';
import { executePlatformRun } from '../../services/platformRuns.js';
import { reserveRunBudget } from '../providers/costEstimator.js';
import { loadProviders } from '../providers/registry.js';

// Use the existing durable queue. Locking also coalesces requests across API/worker processes.
export async function queueForeignDealsSync(tenantId, { scheduled = false } = {}) {
  return knex.transaction(async trx => {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['foreign-sync:' + tenantId]);
    const pending = await trx('jobs').where({ tenant_id: tenantId, kind: 'foreign_deals' }).whereIn('status', ['queued', 'running']).first();
    if (pending) return pending.id;
    if (scheduled) {
      const last = await trx('jobs').where({ tenant_id: tenantId, kind: 'foreign_deals', status: 'done' }).orderBy('finished_at', 'desc').first();
      if (last && Date.now() - new Date(last.finished_at).getTime() < Math.max(1, Number(process.env.FOREIGN_DEALS_SYNC_INTERVAL_HOURS) || 24) * 3600000) return null;
    }
    const id = uid('job_');
    await trx('jobs').insert({ id, tenant_id: tenantId, kind: 'foreign_deals', payload: JSON.stringify({ tenantId }), status: 'queued', priority: 20, created_at: now() });
    return id;
  });
}
registerHandler('foreign_deals', async ({ tenantId, runId: savedRunId }, job) => {
  let runId = savedRunId;
  if (!runId) {
    const created = await knex.transaction(async trx => {
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['platform-run:' + tenantId]);
      if (await trx('runs').where({ tenant_id: tenantId }).whereIn('status', ['queued', 'running']).first()) return null;
      const result = await reserveRunBudget({ tenantId, engine: 'engine_c_international', config: { targetCandidates: 15, targetMarket: 'United States' }, hardCap: Number(process.env.FOREIGN_DEALS_RUN_BUDGET_USD ?? 25), db: trx });
      await trx('jobs').where({ id: job.id, worker_id: job.worker_id }).update({ payload: JSON.stringify({ tenantId, runId: result.run.id }) });
      return result.run.id;
    });
    if (!created) return;
    runId = created;
  }
  await executePlatformRun(runId, tenantId, job);
  const run = await knex('runs').where({ id: runId, tenant_id: tenantId }).first();
  const stats = typeof run.stats_json === 'string' ? JSON.parse(run.stats_json) : run.stats_json || {};
  await knex('jobs').where({ id: job.id, worker_id: job.worker_id }).update({ payload: JSON.stringify({ tenantId, runId, summary: stats.summary }) });
});
let timer = null, startupTimer = null;
export function startForeignDealsScheduler() {
  if (timer) return;
  const tick = async () => {
    // New recurring discovery is explicitly configured in Monitoring Station.
    // Retain the legacy scheduler only behind a separate deliberate opt-in.
    if (process.env.LEGION_ENABLE_LEGACY_AUTOSYNC !== 'true' || process.env.FOREIGN_DEALS_AUTO_SYNC !== 'true') return;
    const providers = await loadProviders(true);
    if (!providers.llm_reasoning?.enabled || !providers.llm_research?.enabled) return;
    const tenants = await knex('tenants').select('id');
    for (const tenant of tenants) await queueForeignDealsSync(tenant.id, { scheduled: true });
  };
  const poll = () => tick().catch(e => console.warn('[foreign-deals] Schedule failed:', e.message));
  startupTimer = setTimeout(poll, 10000);
  startupTimer.unref?.();
  timer = setInterval(poll, 15 * 60000);
  timer.unref?.();
}
export function stopForeignDealsScheduler() {
  clearInterval(timer);
  clearTimeout(startupTimer);
  timer = startupTimer = null;

}
