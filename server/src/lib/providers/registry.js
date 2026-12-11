import knex from '../../db/knex.js';
import { HttpError } from '../util.js';

export const IMPLEMENTED_PROVIDERS = new Set(['direct_crawlee', 'playwright_local', 'brightdata_serp', 'brightdata_unlocker', 'hunter_api', 'crawl4ai', 'luna_discovery', 'gemini_discovery', 'llm_reasoning', 'llm_research']);

let providersCache = null;
let lastLoadedAt = 0;
const CACHE_TTL_MS = 10000; // 10 seconds cache

/**
 * Loads all provider configurations from PostgreSQL.
 */
export async function loadProviders(force = false) {
  const now = Date.now();
  if (!force && providersCache && (now - lastLoadedAt < CACHE_TTL_MS)) {
    return providersCache;
  }
  const rows = await knex('providers').select('*').orderBy('id');
  providersCache = rows.reduce((acc, row) => {
    acc[row.id] = {
      ...row,
      implemented: IMPLEMENTED_PROVIDERS.has(row.id),
      unit_rate: Number(row.unit_rate),
      budget_config: typeof row.budget_config === 'string' ? JSON.parse(row.budget_config) : (row.budget_config || {}),
      policy: typeof row.policy === 'string' ? JSON.parse(row.policy) : (row.policy || {}),
    };
    return acc;
  }, {});
  lastLoadedAt = now;
  return providersCache;
}

/**
 * Gets a specific provider configuration.
 */
export async function getProvider(providerId) {
  const all = await loadProviders();
  return all[providerId] || null;
}

/**
 * Checks whether a provider is enabled and authorized to make a call.
 * If provider is disabled or exceeds hard caps, rejects immediately.
 */
export async function isProviderAllowed(providerId, { estimatedCost = 0, runId = null } = {}) {
  const provider = (await loadProviders(true))[providerId];
  if (!provider) {
    return { allowed: false, reason: `Unknown provider: ${providerId}` };
  }
  if (!provider.implemented) return { allowed: false, reason: `Provider ${providerId} has no live adapter.` };
  if (!provider.enabled) {
    return { allowed: false, reason: `Provider ${provider.name} (${providerId}) is currently disabled by admin policy.` };
  }

  // Check run cap if applicable
  const runCap = provider.budget_config?.run_cap;
  if (runCap && runId) {
    const runSpendRow = await knex('usage_events')
      .where({ run_id: runId, provider_id: providerId })
      .sum('actual_cost as total')
      .first();
    const currentRunSpend = Number(runSpendRow?.total || 0);
    if (currentRunSpend + estimatedCost > runCap) {
      return {
        allowed: false,
        reason: `Provider ${providerId} run budget cap exceeded ($${currentRunSpend.toFixed(2)} + $${estimatedCost.toFixed(2)} > $${runCap})`,
      };
    }
  }

  // Check monthly cap
  const monthlyCap = provider.budget_config?.monthly_cap;
  if (monthlyCap) {
    const monthlySpendRow = await knex('usage_events')
      .where('provider_id', providerId)
      .whereRaw("created_at >= NOW() - INTERVAL '30 days'")
      .sum('actual_cost as total')
      .first();
    const currentMonthlySpend = Number(monthlySpendRow?.total || 0);
    if (currentMonthlySpend + estimatedCost > monthlyCap) {
      return {
        allowed: false,
        reason: `Provider ${providerId} monthly cap exceeded ($${currentMonthlySpend.toFixed(2)} > $${monthlyCap})`,
      };
    }
  }

  return { allowed: true, provider };
}

/**
 * Updates a provider's enabled status, rate card, or budget caps.
 */
export async function updateProvider(providerId, updates = {}) {
  const provider = (await loadProviders(true))[providerId];
  if (!provider) throw new HttpError(404, 'Provider not found');
  if (updates.enabled && !provider.implemented) throw new HttpError(409, 'This provider has no live adapter yet.');
  if (updates.unit_rate != null && (!Number.isFinite(Number(updates.unit_rate)) || Number(updates.unit_rate) < 0)) throw new HttpError(400, 'Rate must be finite and non-negative.');
  for (const field of ['run_cap', 'monthly_cap']) {
    const value = updates.budget_config?.[field];
    if (value != null && (!Number.isFinite(Number(value)) || Number(value) < 0)) throw new HttpError(400, 'Budget caps must be finite and non-negative.');
  }
  const payload = { updated_at: knex.fn.now() };
  if (typeof updates.enabled === 'boolean') payload.enabled = updates.enabled;
  if (updates.unit_rate != null) payload.unit_rate = Number(updates.unit_rate);
  if (updates.budget_config) payload.budget_config = JSON.stringify({ ...provider.budget_config, ...updates.budget_config });
  if (updates.policy) payload.policy = JSON.stringify(updates.policy);

  await knex('providers').where('id', providerId).update(payload);
  return loadProviders(true);
}

/**
 * Lists all providers for administration with live 30-day spend.
 */
export async function listProviders() {
  const all = await loadProviders(true);
  const spends = await knex('usage_events')
    .whereRaw("created_at >= NOW() - INTERVAL '30 days'")
    .groupBy('provider_id')
    .select('provider_id', knex.raw('COALESCE(SUM(actual_cost), 0) as spend_30d'), knex.raw('COUNT(*) FILTER (WHERE actual_cost IS NULL) as unpriced_events'));

  const spendMap = spends.reduce((acc, row) => {
    acc[row.provider_id] = { spend: Number(row.spend_30d), unpriced: Number(row.unpriced_events) };
    return acc;
  }, {});

  return Object.values(all).map(p => ({
    ...p,
    spend_30d: spendMap[p.id]?.spend || 0, unpriced_events: spendMap[p.id]?.unpriced || 0,
  }));
}
