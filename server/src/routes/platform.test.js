import { dbTest } from '../lib/integrationTestDb.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { platformRoutes } from './platform.js';
import knex from '../db/knex.js';
import { Hono } from 'hono';
const app = new Hono();
app.use('*', async (c, next) => { const user = await knex('users').where({ role: 'admin' }).first(); c.set('tenantId', user.tenant_id); c.set('userId', user.id); await next(); });
app.route('/', platformRoutes);

dbTest('Platform API Routes: estimate, provider list, accounts, and cost ledger', async () => {
  // 1. POST /lead-runs/estimate
  const estimateReq = new Request('http://localhost/lead-runs/estimate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      engine: 'engine_c_international',
      targetCandidates: 20,
    }),
  });
  const estimateRes = await app.fetch(estimateReq);
  assert.equal(estimateRes.status, 200);
  const estimateData = await estimateRes.json();
  assert.ok(typeof estimateData.range.expected === 'number');
  assert.ok(Array.isArray(estimateData.candidate_range));

  // 2. GET /providers
  const providersReq = new Request('http://localhost/providers');
  const providersRes = await app.fetch(providersReq);
  assert.equal(providersRes.status, 200);
  const providersData = await providersRes.json();
  assert.ok(Array.isArray(providersData.providers));
  assert.ok(providersData.providers.some(p => p.id === 'direct_crawlee'));

  // 3. GET /accounts
  const accountsReq = new Request('http://localhost/accounts?limit=10');
  const accountsRes = await app.fetch(accountsReq);
  assert.equal(accountsRes.status, 200);
  const accountsData = await accountsRes.json();
  assert.ok(Array.isArray(accountsData.accounts));

  // 4. GET /costs
  const costsReq = new Request('http://localhost/costs?period=30');
  const costsRes = await app.fetch(costsReq);
  assert.equal(costsRes.status, 200);
  const costsData = await costsRes.json();
  assert.ok(typeof costsData.totalSpend === 'number');
  assert.ok(Array.isArray(costsData.events));
});

after(async () => {
  await knex.destroy().catch(() => {});
});
