import { Hono } from 'hono';
import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';
import {
  normalizeSearch,
  nextRuns,
  TEMPLATES,
  INDIA_SOURCES,
  searchEstimate,
} from '../lib/opportunities/config.js';
import { adapterStatus } from '../lib/opportunities/adapters.js';
import {
  enqueueSearch,
  monitorInput,
  validateAdapters,
} from '../services/monitors.js';
import { getAccountDossier } from '../services/leadGraph.js';
import { isTargetSuppressed } from '../services/outreachEngine.js';
import { ensureWorkspaceDefaults } from '../services/workspaceDefaults.js';
import {
  INDUSTRY_OPTIONS,
  SEARCH_OPTIONS,
  locationSuggestions,
} from '../lib/opportunities/pickers.js';

export const workspaceRoutes = new Hono();
const own = async (c, table, id) => {
  const row = await knex(table)
    .where({ id, tenant_id: c.get('tenantId') })
    .first();
  if (!row) throw new HttpError(404, 'Record not found.');
  return row;
};
workspaceRoutes.get('/capabilities', async (c) => {
  await ensureWorkspaceDefaults(c.get('tenantId'));
  const providers = await knex('providers').select(
    'id',
    'enabled',
    'unit_rate',
  );
  return c.json({
    adapters: adapterStatus(),
    providers,
    templates: TEMPLATES,
    indiaSources: INDIA_SOURCES,
    industries: INDUSTRY_OPTIONS,
    searchOptions: SEARCH_OPTIONS,
    revision: process.env.SOURCE_COMMIT || process.env.GIT_COMMIT || 'local',
    usdInr: Number(process.env.USD_INR_ESTIMATE || 90),
  });
});
workspaceRoutes.get('/locations', async (c) => {
  const countries = (c.req.query('countries') || '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
  const saved = await knex('areas')
    .where({ tenant_id: c.get('tenantId') })
    .select('label', 'country_code')
    .orderBy('label')
    .limit(100);
  return c.json({
    options: locationSuggestions(c.req.query('q') || '', countries, saved),
  });
});
workspaceRoutes.get('/searches', async (c) =>
  c.json({
    searches: await knex('saved_searches')
      .where({ tenant_id: c.get('tenantId') })
      .orderBy('updated_at', 'desc'),
  }),
);
workspaceRoutes.post('/searches', async (c) => {
  const body = await c.req.json(),
    config = normalizeSearch(body.config || body);
  const row = {
    id: uid('ss_'),
    tenant_id: c.get('tenantId'),
    name: config.name,
    workspace: config.workspace,
    config: JSON.stringify(config),
  };
  await knex('saved_searches').insert(row);
  return c.json({ search: await own(c, 'saved_searches', row.id) }, 201);
});
workspaceRoutes.patch('/searches/:id', async (c) => {
  const row = await own(c, 'saved_searches', c.req.param('id')),
    body = await c.req.json();
  if (!Number.isInteger(body.version) || body.version < 1)
    throw new HttpError(400, 'Include the saved search version being edited.');
  const config = normalizeSearch(body.config);
  // Version changes require the version the editor actually loaded.
  const changed = await knex('saved_searches')
    .where({ id: row.id, tenant_id: row.tenant_id, version: body.version })
    .update({
      name: config.name,
      workspace: config.workspace,
      config: JSON.stringify(config),
      version: row.version + 1,
      updated_at: knex.fn.now(),
    });
  if (!changed)
    throw new HttpError(
      409,
      'Search changed in another session. Reload before saving.',
    );
  return c.json({ search: await own(c, 'saved_searches', row.id) });
});
workspaceRoutes.post('/estimate', async (c) =>
  c.json(searchEstimate(await c.req.json())),
);
workspaceRoutes.post('/runs', async (c) => {
  const body = await c.req.json();
  let config = body.config;
  if (body.searchId)
    config = (await own(c, 'saved_searches', body.searchId)).config;
  if (typeof config === 'string') config = JSON.parse(config);
  const result = await enqueueSearch({ tenantId: c.get('tenantId'), config });
  return c.json(result, 202);
});
workspaceRoutes.get('/runs', async (c) => {
  const q = knex('runs').where({
    tenant_id: c.get('tenantId'),
    engine: 'legion_search',
  });
  if (['india', 'foreign', 'accounts'].includes(c.req.query('workspace')))
    q.whereRaw("config_json->>'workspace' = ?", [c.req.query('workspace')]);
  return c.json({ runs: await q.orderBy('created_at', 'desc').limit(30) });
});
workspaceRoutes.get('/runs/:id', async (c) => {
  const run = await own(c, 'runs', c.req.param('id'));
  const [events, results, usage] = await Promise.all([
    knex('run_events')
      .where('run_id', run.id)
      .orderBy('created_at', 'asc')
      .limit(500),
    knex('run_accounts as ra')
      .join('accounts as a', 'a.id', 'ra.account_id')
      .where('ra.run_id', run.id)
      .select('a.*', 'ra.assessment', 'ra.is_new'),
    knex('usage_events').where('run_id', run.id).orderBy('created_at', 'asc'),
  ]);
  const exposure = usage.reduce(
    (s, u) =>
      s + Number(u.actual_cost ?? Number(u.quantity) * Number(u.unit_price)),
    0,
  );
  return c.json({
    run,
    events,
    results,
    usage,
    exposure,
    unpriced: usage.filter((u) => u.actual_cost === null).length,
  });
});
workspaceRoutes.get('/accounts', async (c) => {
  const q = knex('accounts')
    .where({ tenant_id: c.get('tenantId') })
    .whereRaw("jsonb_exists(metadata, 'latest_run_id')");
  if (['foreign', 'india'].includes(c.req.query('workspace')))
    q.whereRaw("metadata->>'workspace' = ?", [c.req.query('workspace')]);
  const rows = await q.orderBy('updated_at', 'desc').limit(100);
  return c.json({ accounts: rows });
});
workspaceRoutes.get('/accounts/:id', async (c) => {
  const dossier = await getAccountDossier(c.req.param('id'), c.get('tenantId'));
  if (!dossier) throw new HttpError(404, 'Account not found.');
  const usage = await knex('usage_events as u')
    .join('runs as r', 'r.id', 'u.run_id')
    .where('r.tenant_id', c.get('tenantId'))
    .where((q) =>
      q
        .whereRaw("u.metadata->>'account_id' = ?", [dossier.id])
        .orWhereRaw(
          "jsonb_exists(COALESCE(u.metadata->'account_ids', '[]'::jsonb), ?)",
          [dossier.id],
        ),
    )
    .select('u.*');
  const costs = usage.reduce(
    (sum, u) =>
      sum +
      Number(u.actual_cost ?? Number(u.quantity) * Number(u.unit_price)) /
        Math.max(1, u.metadata?.account_ids?.length || 1),
    0,
  );
  return c.json({
    ...dossier,
    allocatedStageExposureUsd: costs,
    stageCostNote:
      'Includes direct stages and equal allocation of batch stages. Shared discovery is recorded in the run ledger. Unpriced reservations are included.',
  });
});
workspaceRoutes.post('/accounts/:id/research', async (c) => {
  const account = await own(c, 'accounts', c.req.param('id'));
  const previous = account.metadata?.latest_run_id
    ? await knex('runs')
        .where({
          id: account.metadata.latest_run_id,
          tenant_id: account.tenant_id,
        })
        .first()
    : null;
  const body = await c.req.json().catch(() => ({}));
  const input = previous?.config_json || {};
  const config = {
    ...input,
    workspace: 'accounts',
    accountIds: [account.id],
    targetCandidates: 1,
    name: 'Refresh: ' + account.canonical_name,
    refresh: body.refresh === true,
    hardCap: Number(body.hardCap ?? 2),
  };
  return c.json(
    await enqueueSearch({ tenantId: account.tenant_id, config }),
    202,
  );
});
workspaceRoutes.post('/accounts/:id/assign', async (c) => {
  const body = await c.req.json(),
    accountId = c.req.param('id'),
    tenantId = c.get('tenantId');
  const result = await knex.transaction(async (trx) => {
    const account = await trx('accounts')
      .where({ id: accountId, tenant_id: tenantId })
      .forUpdate()
      .first();
    if (!account) throw new HttpError(404, 'Account not found.');
    if (account.metadata?.crm_lead_id)
      return { leadId: account.metadata.crm_lead_id, existing: true };
    if (
      account.status !== 'active' ||
      account.warmth_state === 'Suppressed' ||
      (await isTargetSuppressed(account.domain, trx))
    )
      throw new HttpError(409, 'Account cannot be assigned.');
    if (
      !account.last_verified_at ||
      Date.now() - new Date(account.last_verified_at) > 86400000 ||
      !account.metadata?.assessment?.qualified
    )
      throw new HttpError(
        409,
        'Refresh source verification and qualify the account before assignment.',
      );
    const rep = await trx('users')
      .where({ id: body.repId, tenant_id: tenantId, active: true })
      .first();
    if (!rep) throw new HttpError(400, 'Choose an active team member.');
    const contact = await trx('contacts')
      .where({ account_id: account.id, do_not_contact: false })
      .first();
    const leadId = uid('ld_');
    await trx('leads').insert({
      id: leadId,
      tenant_id: tenantId,
      name: account.canonical_name,
      category: account.sector || 'International',
      normalized_category: account.sector || 'International',
      country_code: account.country,
      website: account.domain ? 'https://' + account.domain : null,
      email: contact?.work_email,
      phone: contact?.phone,
      status: 'approved',
      discovery_status: 'qualified',
      stage: 'todo',
      assigned_to: rep.id,
      score: account.total_score,
      confidence: account.total_score,
      source_url: JSON.stringify({
        account_id: account.id,
        run_id: account.metadata.latest_run_id,
      }),
      score_breakdown: JSON.stringify({
        assessment: account.metadata.assessment,
      }),
    });
    await trx('lead_stage_history').insert({
      id: uid('lsh_'),
      tenant_id: tenantId,
      lead_id: leadId,
      from_stage: null,
      to_stage: 'todo',
      by_user: c.get('userId'),
      reason: 'Human-approved Legion opportunity',
      at: trx.fn.now(),
    });
    await trx('accounts')
      .where('id', account.id)
      .update({
        metadata: JSON.stringify({
          ...account.metadata,
          crm_lead_id: leadId,
          review_status: 'approved',
        }),
        updated_at: trx.fn.now(),
      });
    return { leadId };
  });
  return c.json(result);
});
workspaceRoutes.post('/schedule-preview', async (c) => {
  const body = await c.req.json();
  return c.json({ times: nextRuns(body.cron, body.timezone) });
});
workspaceRoutes.get('/monitors', async (c) => {
  const monitors = await knex('monitors')
    .where({ tenant_id: c.get('tenantId') })
    .orderBy('created_at', 'desc');
  const spend = await knex('usage_events as u')
    .join('runs as r', 'r.id', 'u.run_id')
    .where('r.tenant_id', c.get('tenantId'))
    .where('u.created_at', '>=', new Date(Date.now() - 30 * 86400000))
    .groupBy('r.monitor_id')
    .select('r.monitor_id')
    .sum({
      exposure: knex.raw('COALESCE(u.actual_cost, u.quantity * u.unit_price)'),
    });
  const runs = await knex('runs')
    .where({ tenant_id: c.get('tenantId'), engine: 'legion_search' })
    .orderBy('created_at', 'desc')
    .limit(50);
  return c.json({
    monitors: monitors.map((m) => ({
      ...m,
      exposure: Number(spend.find((s) => s.monitor_id === m.id)?.exposure || 0),
      lastRun: runs.find((r) => r.id === m.last_run_id),
    })),
    notifications: await knex('platform_notifications')
      .where('tenant_id', c.get('tenantId'))
      .orderBy('created_at', 'desc')
      .limit(30),
    policy: await knex('platform_policies')
      .where('tenant_id', c.get('tenantId'))
      .first(),
  });
});
workspaceRoutes.post('/monitors', async (c) => {
  const body = await c.req.json();
  if (body.searchId) {
    const saved = await own(c, 'saved_searches', body.searchId);
    if (!body.config) body.config = saved.config;
  }
  const row = monitorInput(body);
  if (row.status === 'active') await validateAdapters(JSON.parse(row.config));
  row.id = uid('mon_');
  row.tenant_id = c.get('tenantId');
  row.search_id = body.searchId || null;
  await knex('monitors').insert(row);
  return c.json({ monitor: row }, 201);
});
workspaceRoutes.patch('/monitors/:id', async (c) => {
  const row = await own(c, 'monitors', c.req.param('id')),
    body = await c.req.json();
  if (!body.config && !['active', 'paused'].includes(body.status))
    throw new HttpError(
      400,
      'Choose active or paused, or provide an updated monitor configuration.',
    );
  const data = body.config
    ? monitorInput({
        ...row,
        dailyCap: row.daily_cap,
        monthlyCap: row.monthly_cap,
        ...body,
      })
    : { status: body.status === 'active' ? 'active' : 'paused' };
  if (data.status === 'active') {
    await validateAdapters(
      typeof (data.config || row.config) === 'string'
        ? JSON.parse(data.config || row.config)
        : data.config || row.config,
    );
    data.next_run_at = nextRuns(
      data.cron || row.cron,
      data.timezone || row.timezone,
      1,
    )[0];
  }
  await knex('monitors')
    .where('id', row.id)
    .update({ ...data, updated_at: knex.fn.now() });
  if (data.status === 'paused')
    await knex('runs')
      .where({ monitor_id: row.id })
      .whereIn('status', ['queued', 'running'])
      .update({ status: 'cancelled', updated_at: knex.fn.now() });
  return c.json({ monitor: await own(c, 'monitors', row.id) });
});
workspaceRoutes.post('/monitors/:id/run', async (c) => {
  const row = await own(c, 'monitors', c.req.param('id'));
  if (row.status !== 'active')
    throw new HttpError(409, 'Activate this monitor before running it.');
  const result = await enqueueSearch({
    tenantId: row.tenant_id,
    config: row.config,
    monitorId: row.id,
  });
  await knex('monitors')
    .where('id', row.id)
    .update({ last_run_id: result.run.id, last_error: null });
  return c.json(result, 202);
});
workspaceRoutes.patch('/policy', async (c) => {
  const body = await c.req.json(),
    payload = {};
  if (typeof body.paused === 'boolean') payload.paused = body.paused;
  for (const field of ['daily_cap', 'monthly_cap'])
    if (body[field] !== undefined) {
      const n = Number(body[field]);
      if (!Number.isFinite(n) || n <= 0 || n > 1000)
        throw new HttpError(400, 'Caps must be positive and at most 1000 USD.');
      payload[field] = n;
    }
  if (!Object.keys(payload).length)
    throw new HttpError(400, 'No valid budget or pause setting supplied.');
  await knex('platform_policies')
    .insert({ tenant_id: c.get('tenantId'), ...payload })
    .onConflict('tenant_id')
    .merge(payload);
  if (payload.paused)
    await knex('runs')
      .where({ tenant_id: c.get('tenantId'), engine: 'legion_search' })
      .whereIn('status', ['queued', 'running'])
      .update({ status: 'cancelled' });
  return c.json({
    policy: await knex('platform_policies')
      .where('tenant_id', c.get('tenantId'))
      .first(),
  });
});
