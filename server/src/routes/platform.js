import { Hono } from 'hono';
import { workspaceRoutes } from './workspaces.js';
import knex from '../db/knex.js';
import { HttpError, uid } from '../lib/util.js';
import {
  computePreflightEstimate,
  reserveRunBudget,
  getCostLedger,
} from '../lib/providers/costEstimator.js';
import {
  listProviders,
  updateProvider,
} from '../lib/providers/registry.js';
import {
  listAccounts,
  getAccountDossier,
  setAccountWarmth,
} from '../services/leadGraph.js';
import { scheduleWatchJob } from '../services/engineB.js';
import {
  createOutreachDraft,
  approveOutreach,
  sendOutreach,
  addSuppression,
  recordOutreachReply,
  outreachDailyCap,
} from '../services/outreachEngine.js';
import { mailerStatus, sendMail, verifyMailer } from '../lib/mailer.js';
import { requireRole } from '../middleware/context.js';

export const platformRoutes = new Hono();

platformRoutes.use('*', async (c, next) => {
  const tenantId = c.get('tenantId'), userId = c.get('userId');
  const user = tenantId && userId ? await knex('users').where({ id: userId, tenant_id: tenantId, active: true }).first() : null;
  if (!user) throw new HttpError(401, 'Select an active user in this tenant.');
  const adminOnly = c.req.path.includes('/providers') || c.req.path.endsWith('/suppression');
  if ((adminOnly && user.role !== 'admin') || (c.req.method !== 'GET' && !['admin', 'team_lead'].includes(user.role))) throw new HttpError(403, 'This action requires an authorized operator.');
  await next();
});

platformRoutes.route('/legion', workspaceRoutes);

const own = async (c, table, id) => {
  const row = await knex(table).where({ id, tenant_id: c.get('tenantId') }).first();
  if (!row) throw new HttpError(404, 'Record not found');
  return row;
};
/* ------------------------------------------------------------------ */
/* Lead Runs & Preflight Budget Control Plane                         */
/* ------------------------------------------------------------------ */

platformRoutes.get('/lead-runs', async c => c.json({ runs: await knex('runs').where({ tenant_id: c.get('tenantId') }).orderBy('created_at', 'desc').limit(20) }));

platformRoutes.get('/foreign-cohorts', async c => {
  const rows = await knex('foreign_deals as d').leftJoin('leads as l', 'l.id', 'd.crm_lead_id')
    .where('d.tenant_id', c.get('tenantId')).groupBy('d.source_platform', 'd.service_category', 'd.currency')
    .select('d.source_platform', 'd.service_category', 'd.currency')
    .count('d.id as discovered')
    .select(knex.raw("COUNT(*) FILTER (WHERE d.status IN ('QUALIFIED', 'ASSIGNED_TO_SALES', 'IN_DISCUSSION', 'CLOSED_WON', 'CLOSED_LOST')) as qualified"),
      knex.raw("COUNT(*) FILTER (WHERE l.stage = 'success') as won"),
      knex.raw("COUNT(*) FILTER (WHERE l.stage = 'failed') as lost"));
  return c.json({ cohorts: rows });
});

// POST /api/lead-runs/estimate
platformRoutes.post('/lead-runs/estimate', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const estimate = await computePreflightEstimate({
    engine: body.engine || 'engine_c_international',
    targetCandidates: Number(body.targetCandidates ?? 25),
    enableJS: !!body.enableJS,
    enableHunter: !!body.enableHunter,
    enablePaidSerp: !!body.enablePaidSerp,
    queriesCount: body.queries?.length || 3,
  });
  return c.json(estimate);
});

// POST /api/lead-runs
platformRoutes.post('/lead-runs', async c => {
  const tenantId = c.get('tenantId');
  const body = await c.req.json();
  const engine = body.engine || 'engine_c_international';
  if (!['engine_c_international', 'engine_b_watcher'].includes(engine)) throw new HttpError(501, 'This discovery engine has no live source adapter yet.');
  const input = body.config || {};
  const targetCandidates = Number(input.targetCandidates ?? 25);
  if (!Number.isInteger(targetCandidates) || targetCandidates < 1 || targetCandidates > 100) throw new HttpError(400, 'Target must be 1 to 100 candidates.');
  if (input.queries && (!Array.isArray(input.queries) || input.queries.length < 1 || input.queries.length > 20 || input.queries.some(q => typeof q !== 'string' || q.length < 3 || q.length > 500))) throw new HttpError(400, 'Use 1 to 20 search queries, each 3 to 500 characters.');
  const config = { targetCandidates, targetMarket: String(input.targetMarket || 'United States').slice(0, 100),
    enablePaidSerp: input.enablePaidSerp === true, queries: input.queries };
  const result = await knex.transaction(async trx => {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['platform-run:' + tenantId]);
    const existing = await trx('runs').where({ tenant_id: tenantId }).whereIn('status', ['queued', 'running']).first();
    if (existing) return { run: existing, estimate: null, existing: true };
    const reserved = await reserveRunBudget({ tenantId, engine, config, hardCap: Number(body.hardCap ?? 25), db: trx });
    await trx('jobs').insert({ id: uid('job_'), tenant_id: tenantId, kind: 'platform_run', payload: JSON.stringify({ runId: reserved.run.id, tenantId }), status: 'queued', priority: 20 });
    return reserved;
  });
  return c.json({ ...result, candidates: [], queued: true }, 202);
});

// GET /api/lead-runs/:id
platformRoutes.get('/lead-runs/:id', async (c) => {
  const id = c.req.param('id');
  const run = await own(c, 'runs', id);
  if (!run) throw new HttpError(404, 'Run not found');
  const usage = await knex('usage_events').where('run_id', id).orderBy('created_at', 'desc');
  const stats = typeof run.stats_json === 'string' ? JSON.parse(run.stats_json) : run.stats_json || {};
  return c.json({ run, usage, candidates: stats.results || [], summary: stats.summary, error: stats.error });
});

// POST /api/lead-runs/:id/cancel
platformRoutes.post('/lead-runs/:id/cancel', async (c) => {
  const id = c.req.param('id');
  const run = await own(c, 'runs', id);
  if (!run) throw new HttpError(404, 'Run not found');

  await knex('runs').where({ id, tenant_id: c.get('tenantId') }).whereIn('status', ['draft', 'queued', 'running']).update({
    status: 'cancelled',
    updated_at: knex.fn.now(),
  });

  return c.json({ id, status: 'cancelled', message: 'No further stages will start. Requests already in flight may finish and incur charges.' });
});

/* ------------------------------------------------------------------ */
/* Lead Graph & Accounts                                              */
/* ------------------------------------------------------------------ */

// GET /api/accounts
platformRoutes.get('/accounts', async (c) => {
  const tenantId = c.get('tenantId');
  const warmth = c.req.query('stage') || c.req.query('warmth');
  const market = c.req.query('market') || c.req.query('country');
  const scoreMin = Number(c.req.query('score_min') || 0);
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') || 40)));
  if (!Number.isInteger(limit)) throw new HttpError(400, 'Invalid limit');
  const offset = Number(c.req.query('offset') || 0);
  if (!Number.isInteger(offset) || offset < 0 || !Number.isFinite(scoreMin)) throw new HttpError(400, 'Invalid account filter');

  const accounts = await listAccounts({
    warmthState: warmth,
    country: market,
    scoreMin,
    limit,
    offset,
    tenantId,
    reviewOnly: c.req.query('review') === '1',
  });

  const countQuery = knex('accounts').where({ tenant_id: tenantId, status: 'active' }).where('total_score', '>=', scoreMin);
  if (warmth) countQuery.where('warmth_state', warmth);
  if (market) countQuery.where('country', market);
  if (c.req.query('review') === '1') countQuery.where(q => q.whereRaw("metadata->>'latest_run_id' IS NULL").orWhereRaw("metadata->>'review_status' = 'pending'"));
  const { count } = await countQuery.count('* as count').first();
  return c.json({ accounts, count: Number(count) });
});

// GET /api/accounts/:id/evidence
platformRoutes.get('/accounts/:id/evidence', async (c) => {
  const id = c.req.param('id');
  const dossier = await getAccountDossier(id, c.get('tenantId'));
  if (!dossier) throw new HttpError(404, 'Account not found');
  return c.json(dossier);
});

// POST /api/accounts/:id/watch
platformRoutes.post('/accounts/:id/watch', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const intervalHours = Number(body.intervalHours ?? 24);

  const account = await own(c, 'accounts', id);
  if (!account.domain || account.warmth_state === 'Suppressed' || account.status !== 'active') throw new HttpError(409, 'Only active accounts with a public website can be watched.');
  const watchJob = await scheduleWatchJob({
    accountId: id,
    sourceId: body.sourceId || 'direct_web',
    intervalHours,
  });

  return c.json({ watchJob, message: `Account scheduled for watch check every ${intervalHours} hours.` });
});

// POST /api/accounts/:id/review
platformRoutes.post('/accounts/:id/review', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const action = body.action || 'approve'; // approve | watch | reject


  const account = await own(c, 'accounts', id);
  if (!account) throw new HttpError(404, 'Account not found');

  if (action === 'approve') {
    if (account.warmth_state === 'Suppressed' || account.status !== 'active') throw new HttpError(409, 'This account cannot be approved.');
    if (account.metadata?.latest_run_id && !account.metadata?.assessment?.qualified) throw new HttpError(409, 'Research and qualify this account before approving outreach.');
    // If rep assigned, create outreach draft automatically
    const draft = await createOutreachDraft({
      accountId: id,
      tenantId: c.get('tenantId'),
      framework: body.framework || (account.warmth_state === 'Warm' ? 'explicit_request' : 'booking_pain'),
    });
    await knex('accounts').where({ id, tenant_id: c.get('tenantId') }).update({ metadata: JSON.stringify({ ...account.metadata, review_status: 'approved' }), updated_at: knex.fn.now() });
    return c.json({ accountId: id, status: 'approved', draft });
  } else if (action === 'watch') {
    if (!account.domain || account.warmth_state === 'Suppressed') throw new HttpError(409, 'This account cannot be monitored.');
    await scheduleWatchJob({ accountId: id, intervalHours: 48 });
    return c.json({ accountId: id, status: 'watched' });
  } else if (action === 'reject') {
    if (account.metadata?.foreign_deal_id) await knex('foreign_deals').where({ id: account.metadata.foreign_deal_id, tenant_id: c.get('tenantId') }).whereNull('crm_lead_id').update({ status: 'REJECTED', rejection_reason: 'Rejected by operator in the account review queue.', updated_at: knex.fn.now() });
    await knex('accounts').where('id', id).update({
      status: 'rejected',
      metadata: JSON.stringify({ ...(account.metadata || {}), rejection_reason: body.reason || 'Operator rejected' }),
      updated_at: knex.fn.now(),
    });
    return c.json({ accountId: id, status: 'rejected' });
  }

  throw new HttpError(400, 'Invalid review action');
});

/* ------------------------------------------------------------------ */
/* Providers & Cost Ledger                                            */
/* ------------------------------------------------------------------ */

// GET /api/providers
platformRoutes.get('/providers', async (c) => {
  const providers = await listProviders();
  return c.json({ providers });
});

// PATCH /api/providers/:id
platformRoutes.patch('/providers/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const updated = await updateProvider(id, body);
  return c.json({ success: true, provider: updated[id] });
});

// GET /api/costs
platformRoutes.get('/costs', async (c) => {
  const runId = c.req.query('run_id') || null;
  const providerId = c.req.query('provider') || null;
  const period = Number(c.req.query('period') || 30);

  const ledger = await getCostLedger({ tenantId: c.get('tenantId'), runId, providerId, periodDays: period });
  return c.json(ledger);
});

/* ------------------------------------------------------------------ */
/* Outreach Engine & Compliance                                       */
/* ------------------------------------------------------------------ */

// POST /api/outreach/:id/approve
platformRoutes.post('/outreach/:id/approve', async (c) => {
  const id = c.req.param('id');
  const userId = c.get('userId');
  const approved = await approveOutreach(id, { userId, tenantId: c.get('tenantId') });
  return c.json({ outreach: approved, message: 'Message approved by operator for sending.' });
});

// GET /api/outreach/mailer - is SMTP set up, and as whom (never the password)
platformRoutes.get('/outreach/mailer', async (c) => {
  return c.json({ ...mailerStatus(), dailyCap: outreachDailyCap(), postalAddress: Boolean(String(process.env.OUTREACH_POSTAL_ADDRESS || '').trim()) });
});

// POST /api/outreach/mailer/test - sign in to the mail server; with send:true,
// also mail a test message to the sending mailbox itself, never to anyone else
platformRoutes.post('/outreach/mailer/test', async (c) => {
  await requireRole(c, ['admin', 'team_lead']);
  const body = await c.req.json().catch(() => ({}));
  const status = await verifyMailer();
  if (!body.send) return c.json({ ...status, sent: false });
  const delivery = await sendMail({
    to: status.from,
    subject: 'LeadOS outreach test',
    text: 'This is a test from LeadOS. Outreach email is set up and can reach this mailbox.',
  });
  return c.json({ ...status, sent: true, to: status.from, messageId: delivery.messageId });
});

// POST /api/outreach/:id/send
platformRoutes.post('/outreach/:id/send', async (c) => {
  const id = c.req.param('id');
  const result = await sendOutreach(id, { tenantId: c.get('tenantId') });
  return c.json(result);
});

// POST /api/outreach/:id/suppress
platformRoutes.post('/outreach/:id/suppress', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const outreach = await own(c, 'outreach', id);
  if (!outreach) throw new HttpError(404, 'Outreach record not found');

  const contact = await knex('contacts').where('id', outreach.contact_id).first();
  const account = await knex('accounts').where('id', outreach.account_id).first();

  if (contact?.work_email) {
    await addSuppression({ target: contact.work_email, reason: body.reason || 'manual_suppress', type: 'email' });
  }
  if (account?.domain) {
    await addSuppression({ target: account.domain, reason: body.reason || 'manual_suppress', type: 'domain' });
  }

  await setAccountWarmth(outreach.account_id, 'Suppressed', 'Suppressed by operator');
  return c.json({ success: true, message: 'Target email and domain added to global suppression.' });
});

// POST /api/webhooks/replies
platformRoutes.post('/webhooks/replies', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { outreachId, outcome = 'replied_positive', notes = '' } = body;
  if (!outreachId) throw new HttpError(400, 'outreachId is required');

  const result = await recordOutreachReply({ outreachId, outcome, notes, tenantId: c.get('tenantId') });
  return c.json(result);
});

// Manual suppression does not require an existing outreach message.
platformRoutes.post('/suppression', async c => {
  const body = await c.req.json();
  const result = await addSuppression({ target: body.target, reason: body.reason || 'opt_out', type: String(body.target || '').includes('@') ? 'email' : 'domain' });
  return c.json(result, 201);
});
