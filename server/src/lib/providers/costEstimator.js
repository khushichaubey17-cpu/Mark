import knex from '../../db/knex.js';
import { uid, HttpError } from '../util.js';
import { loadProviders } from './registry.js';

export async function computePreflightEstimate({ engine = 'engine_c_international', targetCandidates = 25,
  enablePaidSerp = false, enableJS = false, enableHunter = false, queriesCount = 3 } = {}) {
  if (!Number.isInteger(targetCandidates) || targetCandidates < 1 || targetCandidates > 100) throw new HttpError(400, 'Target candidates must be 1 to 100.');
  if (!Number.isInteger(queriesCount) || queriesCount < 1 || queriesCount > 20) throw new HttpError(400, 'Use 1 to 20 search queries.');
  if (enableJS || enableHunter) throw new HttpError(409, 'Browser and contact enrichment adapters are not implemented.');
  const providers = await loadProviders(true);
  if (engine === 'engine_b_watcher') return { engine, targetCandidates, range: { low: 0, expected: 0, high: 0 },
    candidate_range: [0, targetCandidates], paid_steps: [], unpriced_items: ['Existing hosting and network usage are not invoiced here.'], currency: 'USD', estimate_kind: 'direct_http' };
  const reserve = Number(process.env.FOREIGN_DEALS_STAGE_RESERVE_USD ?? 0.25);
  if (!Number.isFinite(reserve) || reserve <= 0) throw new HttpError(503, 'Invalid inference reservation setting.');
  const search = enablePaidSerp ? queriesCount * Number(providers.brightdata_serp?.unit_rate ?? 0.0015) : 0;
  const unpriced = ['Inference and tool costs are reference estimates, not an invoice. Reservations limit new work, not the upstream bill.'];
  if (!process.env.FOREIGN_DEALS_INPUT_USD_PER_MILLION || !process.env.FOREIGN_DEALS_OUTPUT_USD_PER_MILLION) unpriced.push('Configure input/output model rate cards to estimate inference.');
  if (!process.env.FOREIGN_DEALS_SEARCH_USD_PER_CALL) unpriced.push('Research search-tool charges have no configured rate.');
  return { engine, targetCandidates, range: { low: search, expected: search + targetCandidates * reserve * 2 + (enablePaidSerp ? 0 : reserve), high: search + targetCandidates * reserve * 3 + (enablePaidSerp ? 0 : reserve) },
    candidate_range: [0, targetCandidates], paid_steps: ['Model qualification, source verification and cached strategy', ...(enablePaidSerp ? ['Bright Data SERP'] : [])],
    unpriced_items: unpriced, currency: 'USD', estimate_kind: 'spend_reservation', breakdown: { discovery_serp: search, per_model_stage_reservation: reserve } };
}

export async function reserveRunBudget({ runId, tenantId, engine, config = {}, hardCap = 25, db = knex }) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  if (!Number.isFinite(hardCap) || hardCap < 0 || hardCap > 1000) throw new HttpError(400, 'Run budget must be between 0 and 1000 USD.');
  const estimate = await computePreflightEstimate({ engine, ...config, queriesCount: config.queries?.length || 3 });
  if (estimate.range.high > hardCap) throw new HttpError(400, `Estimated high-end reservation ($${estimate.range.high.toFixed(2)}) exceeds hard budget cap ($${hardCap.toFixed(2)}). Reduce candidates or increase the reservation cap.`);
  const run = { id: runId || uid('lrun_'), tenant_id: tenantId, engine, config_json: JSON.stringify(config),
    estimated_min: estimate.range.low, estimated_max: estimate.range.high, hard_cap: hardCap,
    status: 'queued', stats_json: JSON.stringify({ estimate }) };
  await db('runs').insert(run);
  return { run, estimate };
}

export async function recordUsage({ runId, stage, providerId, quantity = 1, unit = 'request', unitPrice = 0, currency = 'USD', actualCost = null, metadata = {} }) {
  const cost = actualCost ?? quantity * unitPrice;
  if (![quantity, unitPrice, cost].every(n => Number.isFinite(n) && n >= 0)) throw new HttpError(400, 'Invalid usage amount.');
  const id = uid('uevt_');
  await knex.transaction(async trx => {
    await trx('usage_events').insert({ id, run_id: runId, stage, provider_id: providerId, quantity, unit, unit_price: unitPrice, currency, actual_cost: cost, metadata: JSON.stringify(metadata) });
    if (runId) await trx('runs').where('id', runId).increment('actual_cost', cost);
  });
  return { id, cost };
}

export async function getCostLedger({ tenantId, runId = null, providerId = null, periodDays = 30 } = {}) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  if (!Number.isInteger(periodDays) || periodDays < 1 || periodDays > 366) throw new HttpError(400, 'Period must be 1 to 366 days.');
  const base = knex('usage_events as u').join('runs as r', 'r.id', 'u.run_id').where('r.tenant_id', tenantId)
    .where('u.created_at', '>=', new Date(Date.now() - periodDays * 86400000));
  if (runId) base.where('u.run_id', runId);
  if (providerId) base.where('u.provider_id', providerId);
  const [events, total, byStage, byProvider] = await Promise.all([
    base.clone().leftJoin('providers as p', 'p.id', 'u.provider_id').select('u.*', 'p.name as provider_name').orderBy('u.created_at', 'desc').limit(200),
    base.clone().sum('u.actual_cost as total').select(knex.raw('COUNT(*) FILTER (WHERE u.actual_cost IS NULL) as unpriced')) .first(),
    base.clone().groupBy('u.stage').select('u.stage').sum('u.actual_cost as spend').count('* as count'),
    base.clone().groupBy('u.provider_id').select('u.provider_id').sum('u.actual_cost as spend').count('* as count'),
  ]);
  return { totalSpend: Number(total?.total || 0), unpricedEvents: Number(total?.unpriced || 0), periodDays, currency: 'USD', events, byStage, byProvider };
}
