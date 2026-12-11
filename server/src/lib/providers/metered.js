import knex from '../../db/knex.js';
import { uid, HttpError } from '../util.js';

export function stopRun(message, status = 409) {
  const error = new HttpError(status, message);
  error.stopRun = true;
  error.retryable = false;
  return error;
}

// Serialize reservations across workers, including in-flight calls in caps.
// Unknown inference charges keep their reservation and remain visibly unpriced.
export async function meteredCall({ runId, providerId, stage, reserveUsd, call, price, completionReserveUsd = 0, context = {} }) {
  const eventId = uid('uevt_');
  await knex.transaction(async trx => {
    const provider = await trx('providers').where('id', providerId).forUpdate().first();
    const run = await trx('runs').where('id', runId).forUpdate().first();
    if (!provider?.enabled) throw stopRun(`Provider ${providerId} is disabled.`);
    if (!run || run.status !== 'running') throw stopRun('Run is no longer active.');
    if (run.engine === 'legion_search') {
      const policy = await trx('platform_policies').where('tenant_id', run.tenant_id).forUpdate().first();
      if (policy?.paused) throw stopRun('All discovery is paused.');
      const monitor = run.monitor_id ? await trx('monitors').where('id', run.monitor_id).forUpdate().first() : null;
      if (monitor && monitor.status !== 'active') throw stopRun('Monitor is paused.');
      const amount = Number(reserveUsd ?? provider.unit_rate);
      const spend = async (since, monitorOnly) => Number((await trx('usage_events as u').join('runs as r', 'r.id', 'u.run_id')
        .where('r.tenant_id', run.tenant_id).where('u.created_at', '>=', since)
        .modify(q => { if (monitorOnly) q.where('r.monitor_id', run.monitor_id); })
        .sum({ total: trx.raw('COALESCE(u.actual_cost, u.quantity * u.unit_price)') }).first())?.total || 0);
      const day = new Date(Date.now() - 86400000), month = new Date(Date.now() - 30 * 86400000);
      if (policy && (await spend(day, false) + amount > Number(policy.daily_cap) || await spend(month, false) + amount > Number(policy.monthly_cap))) throw stopRun('Workspace daily or monthly allowance exhausted.');
      if (monitor && (await spend(day, true) + amount > Number(monitor.daily_cap) || await spend(month, true) + amount > Number(monitor.monthly_cap))) throw stopRun('Monitor daily or monthly allowance exhausted.');
    }
    const cost = Number(reserveUsd ?? provider.unit_rate);
    if (!Number.isFinite(cost) || cost < 0) throw stopRun('Invalid reservation.');
    const caps = typeof provider.budget_config === 'string' ? JSON.parse(provider.budget_config) : provider.budget_config || {};
    const charged = q => q.sum({ total: trx.raw('COALESCE(actual_cost, quantity * unit_price)') }).first();
    const runSpend = Number((await charged(trx('usage_events').where('run_id', runId)))?.total || 0);
    const providerSpend = Number((await charged(trx('usage_events').where({ run_id: runId, provider_id: providerId })))?.total || 0);
    const monthSpend = Number((await charged(trx('usage_events').where('provider_id', providerId).where('created_at', '>=', new Date(Date.now() - 30 * 86400000))))?.total || 0);
    if ((run.hard_cap != null && runSpend + cost + completionReserveUsd > Number(run.hard_cap)) || (caps.run_cap > 0 && providerSpend + cost > caps.run_cap) || (caps.monthly_cap > 0 && monthSpend + cost > caps.monthly_cap)) {
      throw stopRun('Spend reservation would exceed the run or provider budget.');
    }
    await trx('usage_events').insert({ id: eventId, run_id: runId, stage, provider_id: providerId,
      quantity: 1, unit: 'request', unit_price: cost, actual_cost: null,
      metadata: JSON.stringify({ ...context, charge_status: 'reserved' }) });
  });
  try {
    const result = await call();
    const amount = price ? price(result) : Number(reserveUsd);
    const known = amount != null && Number.isFinite(amount) && amount >= 0;
    await knex.transaction(async trx => {
      await trx('usage_events').where('id', eventId).update({ actual_cost: known ? amount : null,
        metadata: JSON.stringify({ ...context, charge_status: known ? 'reference_estimate' : 'unpriced',
          model: result.model, tokens_in: result.tokensIn, tokens_out: result.tokensOut, web_search_calls: result.webSearchCalls,
          cached_input_tokens: result.cachedTokens, cache_write_tokens: result.cacheWriteTokens,
          billed_units: result.billedUnits, billed_unit_type: result.unit,
          fallback: result.fallback === true }) });
      if (known) await trx('runs').where('id', runId).increment('actual_cost', amount);
    });
    return result;
  } catch (error) {
    // A timeout may have been billed upstream. Do not silently release it.
    // Explicit input/auth/quota rejection happens before an accepted model
    // completion. Server failures/timeouts remain conservatively reserved.
    const rejected = [400, 401, 403, 404, 429].includes(error.status);
    await knex('usage_events').where('id', eventId).update({ ...(rejected ? { actual_cost: 0 } : {}),
      metadata: JSON.stringify({ ...context, charge_status: rejected ? 'rejected_no_completion' : 'unknown_after_error', http_status: error.status || null, error_code: error.code || null, parameter: error.parameter || null }) });
    throw error;
  }
}

export function inferencePrice(result) {
  const input = process.env.FOREIGN_DEALS_INPUT_USD_PER_MILLION;
  const output = process.env.FOREIGN_DEALS_OUTPUT_USD_PER_MILLION;
  if (input == null || output == null || result.tokensIn == null || result.tokensOut == null) return null;
  if (![Number(input), Number(output)].every(n => Number.isFinite(n) && n >= 0)) return null;
  // Research tool charges require their own configured rate; missing telemetry is unknown.
  const searchRate = process.env.FOREIGN_DEALS_SEARCH_USD_PER_CALL;
  if (result.grounded && (result.webSearchCalls == null || searchRate == null)) return null;
  if (searchRate != null && (!Number.isFinite(Number(searchRate)) || Number(searchRate) < 0)) return null;
  return (result.tokensIn * Number(input) + result.tokensOut * Number(output)) / 1e6
    + (result.webSearchCalls || 0) * Number(searchRate || 0);
}
