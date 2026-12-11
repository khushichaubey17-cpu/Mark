import { Hono } from 'hono';
import { requireRole } from '../middleware/context.js';
import {
  getOverview,
  getState,
  updateState,
  listProspects,
  getProspect,
  skipProspect,
  promoteCompany,
  queueTick,
  queueRefresh,
} from '../services/prospector.js';

export const prospectorRoutes = new Hono();

prospectorRoutes.get('/overview', async (c) => c.json(await getOverview(c.get('tenantId'))));

prospectorRoutes.get('/state', async (c) => c.json(await getState(c.get('tenantId'))));

prospectorRoutes.patch('/state', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  const body = await c.req.json().catch(() => ({}));
  const tenantId = c.get('tenantId');
  const state = await updateState(tenantId, body);
  if (state.enabled) await queueTick(tenantId);
  return c.json(state);
});

prospectorRoutes.post('/run', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  const jobId = await queueTick(c.get('tenantId'), { force: true });
  return c.json({ jobId });
});

prospectorRoutes.post('/refresh', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  const jobId = await queueRefresh(c.get('tenantId'));
  return c.json({ jobId });
});

prospectorRoutes.get('/prospects', async (c) => c.json({
  prospects: await listProspects({
    status: c.req.query('status') || 'qualified',
    segment: c.req.query('segment') || null,
    q: c.req.query('q') || null,
    limit: c.req.query('limit'),
    offset: c.req.query('offset'),
  }),
}));

prospectorRoutes.get('/prospects/:host', async (c) => c.json(await getProspect(c.req.param('host'))));

prospectorRoutes.post('/prospects/:host/promote', async (c) => {
  await requireRole(c, ['admin', 'team_lead', 'rep']);
  const tenantId = c.get('tenantId');
  const state = await getState(tenantId);
  const result = await promoteCompany(c.req.param('host'), { tenantId, handoff: state.handoff });
  return c.json({ result, prospect: await getProspect(c.req.param('host')) });
});

prospectorRoutes.post('/prospects/:host/skip', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json(await skipProspect(c.req.param('host'), body.reason || undefined));
});
