import { Hono } from 'hono';
import {
  decideMail,
  discoveryStatus,
  estimateDiscovery,
  getMail,
  excludeAccount,
  restoreAccount,
  getSellbirdOverview,
  listLinkedAccounts,
  pushToSellbird,
  runDiscovery,
  syncFromSellbird,
} from '../services/sellbird.js';
import { requireRole } from '../middleware/context.js';

/**
 * /api/sellbird: the foreign-deals email engine (integrations/sellbird).
 * Approving and sending email stay in Sellbird's own dashboard, on purpose:
 * one place where a person reads every email before it goes.
 */
const app = new Hono();

app.get('/overview', async (c) => c.json(await getSellbirdOverview({ tenantId: c.get('tenantId') })));

app.get('/accounts', async (c) => c.json({
  accounts: await listLinkedAccounts({
    tenantId: c.get('tenantId'),
    limit: c.req.query('limit'),
    view: c.req.query('view') === 'excluded' ? 'excluded' : 'active',
  }),
}));

app.post('/accounts/:id/exclude', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json(await excludeAccount({ accountId: c.req.param('id'), reason: body.reason }));
});

app.post('/accounts/:id/restore', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  return c.json(await restoreAccount({ accountId: c.req.param('id') }));
});

app.get('/mail', async (c) => c.json(await getMail({ tenantId: c.get('tenantId') })));

// Approving sends a real email (inside its send window): leads only.
app.post('/mail/:id/:action', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  return c.json(await decideMail({ id: c.req.param('id'), action: c.req.param('action') }));
});

app.post('/sync', async (c) => c.json(await syncFromSellbird({ tenantId: c.get('tenantId') })));

app.post('/push', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  const body = await c.req.json().catch(() => ({}));
  const accountIds = Array.isArray(body.accountIds) ? body.accountIds.map(String).slice(0, 200) : null;
  return c.json(await pushToSellbird({ tenantId: c.get('tenantId'), accountIds }));
});

app.post('/discovery/estimate', async (c) => c.json(await estimateDiscovery(await c.req.json().catch(() => ({})))));

app.post('/discovery', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  return c.json(await runDiscovery(await c.req.json().catch(() => ({}))));
});

app.get('/discovery', async (c) => c.json(await discoveryStatus()));

export default app;
