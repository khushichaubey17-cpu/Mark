// Explicit opt-in only. Disposable database; Bright Data/Hunter disabled.
// At most two shortlisted companies. Model retries still respect run allowance.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
if (process.env.LEGION_ALLOW_LIVE_SMOKE !== '1')
  throw new Error(
    'Set LEGION_ALLOW_LIVE_SMOKE=1 to authorize this small paid-provider smoke check.',
  );
dotenv.config({
  path:
    process.env.LEGION_SMOKE_ENV_FILE ||
    fileURLToPath(new URL('../../../.env.prod', import.meta.url)),
});
if (!process.env.OPENAI_API_KEY || !process.env.GEMINI_API_KEY)
  throw new Error('Both provider credentials are required.');
const pg = await PGlite.create({ extensions: { pg_trgm } });
const socket = new PGLiteSocketServer({
  db: pg,
  port: 0,
  host: '127.0.0.1',
  maxConnections: 8,
});
await socket.start();
process.env.DATABASE_URL =
  'postgresql://postgres:postgres@' + socket.getServerConn() + '/postgres';
process.env.NODE_ENV = 'test';
process.env.PG_POOL_MAX = '8';
const { default: db } = await import('../src/db/knex.js');
try {
  await db.migrate.latest();
  await db('tenants').insert({
    id: 'smoke_tenant',
    name: 'Disposable live smoke',
  });
  const { enqueueSearch } = await import('../src/services/monitors.js');
  const { executePlatformRun } =
    await import('../src/services/platformRuns.js');
  const result = await enqueueSearch({
    tenantId: 'smoke_tenant',
    config: {
      name: 'Tiny live foreign search',
      workspace: 'foreign',
      countries: ['United Kingdom'],
      industries: ['Private healthcare clinics'],
      services: ['Website and online booking'],
      signals: ['New branch', 'Expansion'],
      depth: 'quick',
      targetCandidates: 2,
      hardCap: 3,
      providers: {
        luna: true,
        gemini: true,
        brightdata: false,
        hunter: false,
        unlocker: false,
      },
      actions: { notify: false, review: true, draft: false },
    },
  });
  const runId = result.run.id;
  const timer = setInterval(async () => {
    const events = await db('run_events')
      .where('run_id', runId)
      .orderBy('created_at', 'desc')
      .limit(1);
    console.log('Live smoke progress:', events[0]?.message || 'queued');
  }, 25000);
  try {
    if (process.argv.includes('--assess-only')) {
      const { executeOpportunityRun } =
        await import('../src/services/opportunityRuns.js');
      await db('runs').where('id', runId).update({ status: 'running' });
      const run = await db('runs').where('id', runId).first();
      const output = await executeOpportunityRun(run, {
        active: async () => true,
        discover: async () => ({
          contributions: { supplied_public_url: 1 },
          candidates: [
            {
              name: 'Cadogan Clinic',
              website: 'https://www.cadoganclinic.com/',
              country: 'United Kingdom',
              industry: 'Private healthcare',
              lane: 'icp',
              eventType: 'icp_fit',
              whyFit:
                'Clinic website supplied for a focused assessment transport check, not proof of buying intent.',
              whyNow: 'Unconfirmed',
              providers: ['supplied_public_url'],
              evidence: [
                {
                  url: 'https://www.cadoganclinic.com/',
                  excerpt:
                    'Public company website; actual observations must come from the fetch.',
                },
              ],
            },
          ],
        }),
      });
      await db('runs')
        .where('id', runId)
        .update({ status: 'completed', stats_json: JSON.stringify(output) });
    } else await executePlatformRun(runId, 'smoke_tenant');
  } catch (e) {
    console.log(
      'Live smoke stopped:',
      e.stopRun ? e.message : 'Provider or output error',
    );
    await db('runs')
      .where({ id: runId, status: 'running' })
      .update({ status: 'failed' });
  } finally {
    clearInterval(timer);
  }
  const run = await db('runs').where('id', runId).first(),
    usage = await db('usage_events').where('run_id', runId);
  const rows = await db('run_accounts as ra')
    .join('accounts as a', 'a.id', 'ra.account_id')
    .where('run_id', runId)
    .select('a.canonical_name', 'a.domain', 'a.total_score', 'a.warmth_state');
  console.log(
    JSON.stringify(
      {
        status: run.status,
        summary: run.stats_json?.summary,
        error: run.stats_json?.error,
        warnings: (
          await db('run_events')
            .where('run_id', runId)
            .whereIn('stage', ['warning', 'fallback'])
        ).map((e) => e.message),
        modelRequests: usage.map((u) => ({
          provider: u.provider_id,
          stage: u.stage,
          model: u.metadata?.model,
          tokensIn: u.metadata?.tokens_in,
          tokensOut: u.metadata?.tokens_out,
          costStatus: u.metadata?.charge_status,
          httpStatus: u.metadata?.http_status,
          errorCode: u.metadata?.error_code,
          parameter: u.metadata?.parameter,
        })),
        results: rows,
        brightDataCalls: usage.filter(
          (u) => u.provider_id === 'brightdata_serp',
        ).length,
        hunterCalls: usage.filter((u) => u.provider_id === 'hunter_api').length,
      },
      null,
      2,
    ),
  );
  if (run.status !== 'completed') process.exitCode = 1;
} finally {
  await db.destroy();
  await socket.stop();
  await pg.close();
}
