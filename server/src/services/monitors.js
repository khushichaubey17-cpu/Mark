import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';
import {
  nextRuns,
  normalizeSearch,
  searchEstimate,
} from '../lib/opportunities/config.js';
import { adapterStatus } from '../lib/opportunities/adapters.js';
import { ensureWorkspaceDefaults } from './workspaceDefaults.js';

export async function validateAdapters(config, db = knex) {
  const status = adapterStatus();
  const mapping = {
    luna: 'luna_discovery',
    gemini: 'gemini_discovery',
    brightdata: 'brightdata_serp',
    hunter: 'hunter_api',
    unlocker: 'brightdata_unlocker',
    crawl4ai: 'crawl4ai',
    javascript: 'playwright_local',
  };
  const providers = await db('providers').whereIn('id', Object.values(mapping));
  for (const [name, enabled] of Object.entries(config.providers)) {
    if (!enabled) continue;
    if (!status[name]?.configured)
      throw new HttpError(
        409,
        `${name} credentials or endpoint are not configured.`,
      );
    if (!providers.find((p) => p.id === mapping[name])?.enabled)
      throw new HttpError(
        409,
        `${name} is disabled in Settings. An admin must enable it first.`,
      );
  }
  if (!process.env.OPENAI_API_KEY && !process.env.GEMINI_API_KEY)
    throw new HttpError(409, 'Qualification requires an OpenAI or Gemini key.');
  if (!(await db('providers').where('id', 'direct_crawlee').first())?.enabled)
    throw new HttpError(409, 'Enable public HTTP crawling in Settings.');
}
export async function enqueueSearch({
  tenantId,
  config,
  monitorId = null,
  db = knex,
}) {
  config = normalizeSearch(config);
  if (monitorId) config.refreshEvidence = true;
  await ensureWorkspaceDefaults(tenantId, db);
  await validateAdapters(config, db);
  const estimate = searchEstimate(config);
  return db.transaction(async (trx) => {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
      'legion-enqueue:' + tenantId,
    ]);
    await trx('platform_policies')
      .insert({ tenant_id: tenantId })
      .onConflict('tenant_id')
      .ignore();
    const policy = await trx('platform_policies')
      .where('tenant_id', tenantId)
      .first();
    if (policy?.paused)
      throw new HttpError(
        409,
        'All discovery is paused. Resume it in Monitoring Station.',
      );
    if (monitorId) {
      const existing = await trx('runs')
        .where({ monitor_id: monitorId })
        .whereIn('status', ['queued', 'running'])
        .first();
      if (existing) return { run: existing, existing: true };
    }
    const id = uid('lrun_');
    const run = {
      id,
      tenant_id: tenantId,
      engine: 'legion_search',
      monitor_id: monitorId,
      status: 'queued',
      hard_cap: config.hardCap,
      config_json: JSON.stringify(config),
      estimated_min: 0,
      estimated_max: estimate.expected,
      stats_json: JSON.stringify({ estimate }),
    };
    await trx('runs').insert(run);
    await trx('jobs').insert({
      id: uid('job_'),
      tenant_id: tenantId,
      kind: 'platform_run',
      status: 'queued',
      priority: 20,
      payload: JSON.stringify({ runId: id, tenantId }),
    });
    return { run, estimate };
  });
}
export function monitorInput(body) {
  const config = normalizeSearch(body.config);
  const cron = String(body.cron || '0 9 * * 1-5'),
    timezone = String(body.timezone || 'Asia/Kolkata');
  const next = nextRuns(cron, timezone);
  if (next[1] - next[0] < 3600000)
    throw new HttpError(
      400,
      'Use an hourly or less frequent monitor schedule.',
    );
  const daily = Number(body.dailyCap ?? config.hardCap ?? 10),
    monthly = Number(
      body.monthlyCap ?? (config.hardCap == null ? 50 : config.hardCap * 10),
    );
  if (
    ![daily, monthly].every((n) => Number.isFinite(n) && n > 0 && n <= 1000) ||
    daily > monthly
  )
    throw new HttpError(
      400,
      'Budget caps must be positive, at most 1000 USD, and daily must not exceed monthly.',
    );
  return {
    name: String(body.name || config.name)
      .trim()
      .slice(0, 150),
    config: JSON.stringify(config),
    cron,
    timezone,
    daily_cap: daily,
    monthly_cap: monthly,
    status: body.status === 'active' ? 'active' : 'paused',
    next_run_at: next[0],
  };
}
export async function monitorTick() {
  const due = await knex('monitors')
    .where('status', 'active')
    .where('next_run_at', '<=', knex.fn.now())
    .select('id');
  for (const { id } of due) {
    await knex.transaction(async (trx) => {
      const monitor = await trx('monitors')
        .where('id', id)
        .forUpdate()
        .skipLocked()
        .first();
      if (
        !monitor ||
        monitor.status !== 'active' ||
        new Date(monitor.next_run_at) > new Date()
      )
        return;
      const policy = await trx('platform_policies')
        .where('tenant_id', monitor.tenant_id)
        .first();
      if (policy?.paused) return;
      try {
        const config =
          typeof monitor.config === 'string'
            ? JSON.parse(monitor.config)
            : monitor.config;
        const result = await enqueueSearch({
          tenantId: monitor.tenant_id,
          config,
          monitorId: id,
          db: trx,
        });
        await trx('monitors')
          .where('id', id)
          .update({
            next_run_at: nextRuns(monitor.cron, monitor.timezone, 1)[0],
            last_run_id: result.run.id,
            last_error: null,
            updated_at: trx.fn.now(),
          });
      } catch (e) {
        await trx('monitors')
          .where('id', id)
          .update({
            status: 'paused',
            last_error: e.status
              ? e.message
              : 'Monitor enqueue failed. Check configuration.',
            updated_at: trx.fn.now(),
          });
      }
    });
  }
}
