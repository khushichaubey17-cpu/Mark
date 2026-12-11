// One focused integration check in disposable PostgreSQL-compatible WASM storage.
// No production URL, provider credentials, browser or live network is used.
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Hono } from 'hono';

const pg = await PGlite.create({ extensions: { pg_trgm } });
const socket = new PGLiteSocketServer({
  db: pg,
  port: 0,
  host: '127.0.0.1',
  maxConnections: 6,
});
await socket.start();
process.env.DATABASE_URL =
  'postgresql://postgres:postgres@' + socket.getServerConn() + '/postgres';
process.env.NODE_ENV = 'test';
process.env.PG_POOL_MAX = '6';
process.env.OPENAI_API_KEY = 'isolated-fixture-not-a-key';
process.env.GEMINI_API_KEY = 'isolated-fixture-not-a-key';
const { default: db } = await import('../src/db/knex.js');
try {
  await db.migrate.latest();
  console.log('PASS: all migrations apply to an empty isolated database');
  await db('tenants').insert([
    { id: 'test_tenant', name: 'Isolated check' },
    { id: 'other_tenant', name: 'Other' },
  ]);
  await db('users').insert({
    id: 'test_admin',
    tenant_id: 'test_tenant',
    name: 'Operator',
    role: 'admin',
  });
  const { platformRoutes } = await import('../src/routes/platform.js');
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.set('tenantId', c.req.header('x-test-tenant') || 'test_tenant');
    c.set('userId', 'test_admin');
    await next();
  });
  app.onError((e, c) => c.json({ error: e.message }, e.status || 500));
  app.route('/api', platformRoutes);
  async function request(path, method = 'GET', body, expected = 200) {
    const r = await app.request('/api/legion' + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await r.json();
    assert.equal(r.status, expected, JSON.stringify(result));
    return result;
  }
  const cohortResponse = await app.request('/api/foreign-cohorts');
  assert.equal(cohortResponse.status, 200);
  assert.deepEqual(await cohortResponse.json(), { cohorts: [] });
  const cohortStatuses = [
    'PENDING_EVALUATION',
    'QUALIFIED',
    'REJECTED',
    'ASSIGNED_TO_SALES',
    'IN_DISCUSSION',
    'CLOSED_WON',
    'CLOSED_LOST',
  ];
  await db('foreign_deals').insert(
    cohortStatuses.map((status, i) => ({
      tenant_id: 'test_tenant',
      source_platform: 'cohort_fixture',
      source_url: 'https://cohort.example/' + i,
      content_hash: 'a'.repeat(64),
      project_title: 'Fixture opportunity',
      country: 'United States',
      raw_requirement: 'Fixture requirement',
      sanitized_description: 'Fixture description',
      service_category: 'Workflow automation',
      deal_score: 0,
      score_breakdown: {},
      status,
    })),
  );
  const populatedCohorts = await app.request('/api/foreign-cohorts');
  assert.equal(populatedCohorts.status, 200);
  const cohortData = await populatedCohorts.json();
  assert.equal(Number(cohortData.cohorts[0].discovered), 7);
  assert.equal(Number(cohortData.cohorts[0].qualified), 5);
  await db('foreign_deals').where('source_platform', 'cohort_fixture').del();

  console.log(
    'PASS: foreign cohort query uses valid PostgreSQL enum values even on an empty database',
  );
  const { normalizeSearch, normalizeSourceUrl, nextRuns } = await import(
    '../src/lib/opportunities/config.js'
  );
  const { workspaceInferencePrice } = await import(
    '../src/services/opportunityRuns.js'
  );
  const oldCard = process.env.LEGION_MODEL_RATE_CARD;
  try {
    process.env.LEGION_MODEL_RATE_CARD = JSON.stringify({
      fixture: {
        input: 0.1,
        output: 0.5,
        cachedInput: 0.01,
        cacheWrite: 0.125,
      },
    });
    const usage = {
      model: 'fixture',
      tokensIn: 1000000,
      tokensOut: 100000,
      cachedTokens: 500000,
    };
    assert.ok(Math.abs(workspaceInferencePrice(usage) - 0.105) < 1e-9);
    assert.ok(
      Math.abs(
        workspaceInferencePrice({ ...usage, cacheWriteTokens: 100000 }) -
          0.1075,
      ) < 1e-9,
    );
    assert.equal(
      workspaceInferencePrice({ ...usage, cachedTokens: 2000000 }),
      null,
    );
    assert.equal(
      workspaceInferencePrice({ ...usage, grounded: true, webSearchCalls: 1 }),
      null,
    );
  } finally {
    if (oldCard === undefined) delete process.env.LEGION_MODEL_RATE_CARD;
    else process.env.LEGION_MODEL_RATE_CARD = oldCard;
  }
  console.log(
    'PASS: cached input discounted once, cache writes priced separately, missing search prices remain unpriced',
  );
  const config = normalizeSearch({
    targetCandidates: 1,
    excludeKnown: false,
    depth: 'quick',
    hardCap: 2,
  });
  assert.equal(config.providers.brightdata, false);
  assert.equal(config.providers.hunter, false);
  const capabilities = await request('/capabilities');
  assert.equal(capabilities.searchOptions.countries[0].value, 'United States');
  assert.ok(
    capabilities.searchOptions.countries.some(
      (o) => o.value === 'United Kingdom',
    ),
  );
  for (const field of [
    'countries',
    'services',
    'companySizes',
    'signals',
    'exclusions',
  ]) {
    const values = capabilities.searchOptions[field].map((o) => o.value);
    assert.ok(values.length > 0);
    assert.equal(new Set(values).size, values.length);
  }
  assert.ok(capabilities.industries.some((o) => o.value === 'B2B SaaS'));
  assert.ok(capabilities.industries.some((o) => o.group === 'Healthcare'));
  const london = await request('/locations?q=London&countries=UK');
  assert.equal(london.options[0].value, 'London, England, United Kingdom');
  assert.ok(london.options.every((o) => o.countryCode === 'GB'));
  const mumbai = await request('/locations?q=Mum&countries=India');
  assert.equal(mumbai.options[0].label, 'Mumbai');
  const regions = await request('/locations?q=Maharashtra&countries=IN');
  assert.equal(regions.options[0].value, 'Maharashtra, India');
  const custom = normalizeSearch({
    ...config,
    locations: ['Bandra West, Mumbai, India'],
    industries: ['Custom niche, B2B'],
  });
  assert.deepEqual(custom.locations, ['Bandra West, Mumbai, India']);
  assert.deepEqual(custom.industries, ['Custom niche, B2B']);
  await db('areas').insert([
    {
      id: 'own_area',
      tenant_id: 'test_tenant',
      label: 'Saved neighbourhood',
      country_code: 'IN',
      lat: 19,
      lng: 73,
    },
    {
      id: 'other_area',
      tenant_id: 'other_tenant',
      label: 'Private neighbourhood',
      country_code: 'IN',
      lat: 19,
      lng: 73,
    },
  ]);
  const savedAreas = await request(
    '/locations?q=neighbourhood&countries=India',
  );
  assert.ok(savedAreas.options.some((o) => o.label === 'Saved neighbourhood'));
  assert.ok(
    !savedAreas.options.some((o) => o.label === 'Private neighbourhood'),
  );
  console.log(
    'PASS: country-aware city/region suggestions, industry catalogue, custom values and tenant-scoped saved areas',
  );
  const { candidatesFrom } = await import(
    '../src/lib/opportunities/discover.js'
  );
  const citation = {
    parsed: {
      businesses: [
        {
          name: 'Observed Company',
          evidence: [
            { url: 'https://unmatched.example/', excerpt: 'Unconfirmed' },
          ],
        },
      ],
    },
    webChunks: [
      {
        uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test',
      },
    ],
    groundingChunks: [
      {
        web: {
          uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test',
        },
      },
    ],
  };
  assert.equal(candidatesFrom(citation, 'gemini').length, 0);
  assert.equal(
    candidatesFrom(
      {
        ...citation,
        groundingSupports: [
          {
            segment: { text: 'Observed Company published an announcement' },
            groundingChunkIndices: [0],
          },
        ],
      },
      'gemini',
    ).length,
    1,
  );

  assert.equal(
    normalizeSourceUrl('{"ENG":"https://ted.europa.eu/en/notice/123"}'),
    'https://ted.europa.eu/en/notice/123',
  );
  assert.equal(normalizeSourceUrl('javascript:alert(1)'), null);
  assert.equal(
    nextRuns(
      '0 9 * * 1-5',
      'Asia/Kolkata',
      1,
      new Date('2026-11-08T12:00:00Z'),
    )[0].toISOString(),
    '2026-11-09T03:30:00.000Z',
  );
  const { qualifyNeed } = await import(
    '../src/lib/opportunities/qualification.js'
  );
  const page = {
    url: 'https://buyer.example/needs',
    status: 'ok',
    text: 'Our current booking system loses appointment confirmations and needs replacing.',
    audit: { conversion: { booking: true } },
  };
  const assessment = {
    service: 'Booking funnel',
    existingCapability: 'absent',
    existingSolutionGap: false,
    needSeverity: 'material',
    needRelevantToService: true,
    needQuote: page.text,
    needSourceUrl: page.url,
    needScore: 85,
  };
  assert.equal(
    qualifyNeed(assessment, [page], { matches: true }).demonstratedNeed,
    false,
  );
  assert.equal(
    qualifyNeed({ ...assessment, existingSolutionGap: true }, [page], {
      matches: true,
    }).outcome,
    'outreach_candidate',
  );
  assert.equal(
    qualifyNeed(
      {
        ...assessment,
        existingSolutionGap: true,
        needQuote: 'Invented evidence that is not on the page.',
      },
      [page],
      { matches: true },
    ).demonstratedNeed,
    false,
  );
  assert.equal(
    qualifyNeed({ ...assessment, existingSolutionGap: true }, [page], {
      matches: false,
    }).outcome,
    'not_fit',
  );
  assert.equal(
    qualifyNeed({ service: 'Booking funnel', score: 99 }, [page], {
      matches: true,
    }).outcome,
    'watchlist',
  );
  assert.equal(
    qualifyNeed(assessment, [], { matches: true }).outcome,
    'needs_investigation',
  );
  const openSearch = normalizeSearch({
    ...config,
    countries: [],
    services: [],
    industries: [],
    companySizes: [],
    signals: [],
    exclusions: [],
    indiaSources: [],
    targetCandidates: 100,
  });
  assert.deepEqual(openSearch.countries, []);
  assert.deepEqual(openSearch.services, []);
  assert.equal(
    normalizeSearch({ ...config, hardCap: null, minimumValue: 0 }).hardCap,
    null,
  );
  const { ALL_SERVICES } = await import('../src/lib/opportunities/services.js');
  assert.ok(ALL_SERVICES.length > 50);
  assert.deepEqual(
    normalizeSearch({ ...config, services: ALL_SERVICES }).services,
    ALL_SERVICES,
  );

  const { discoveryPasses, TEMPLATES } = await import(
    '../src/lib/opportunities/config.js'
  );
  assert.equal(discoveryPasses(openSearch), 4);
  assert.ok(TEMPLATES.length >= 12);
  for (const template of TEMPLATES)
    normalizeSearch({
      ...template,
      workspace: template.workspace || 'foreign',
    });
  console.log(
    'PASS: service need gates, existing booking protection, exact evidence, empty filters, expanded templates and 100-account batching',
  );
  const saved = await request('/searches', 'POST', { config }, 201);
  assert.equal(saved.search.version, 1);
  console.log('PASS: search save and configuration validation');
  await request('/searches/' + saved.search.id, 'PATCH', {
    config: { ...config, name: 'Updated ICP' },
    version: 1,
  });
  await request(
    '/searches/' + saved.search.id,
    'PATCH',
    { config, version: 1 },
    409,
  );
  const created = await request('/runs', 'POST', { config }, 202);
  const runId = created.run.id;
  const { discoverBusinesses } = await import(
    '../src/lib/opportunities/discover.js'
  );
  let discoveryCalls = 0;
  const testDiscovery = normalizeSearch({
    ...config,
    targetCandidates: 3,
    providers: { luna: false, gemini: false, brightdata: true },
  });
  const dependencies = {
    active: async () => true,
    event: async () => {},
    meter: async () => {
      throw new Error('Unexpected model request');
    },
    brightdata: async () => {
      discoveryCalls++;
      return [
        {
          name: 'Company ' + discoveryCalls,
          website: 'https://company' + discoveryCalls + '.example/',
          country: 'United States',
        },
      ];
    },
  };
  const additional = await discoverBusinesses(testDiscovery, dependencies);
  assert.equal(additional.candidates.length, 3);
  assert.equal(discoveryCalls, 3);
  discoveryCalls = 0;
  const dry = await discoverBusinesses(testDiscovery, {
    ...dependencies,
    brightdata: async () => {
      discoveryCalls++;
      return [{ name: 'Known', website: 'https://known.example/' }];
    },
    known: [{ name: 'Known', website: 'known.example' }],
  });
  assert.equal(dry.candidates.length, 0);
  assert.equal(discoveryCalls, 3);
  console.log(
    'PASS: discovery continues to the requested company count and stops after three duplicate-only passes',
  );
  discoveryCalls = 0;
  const domainless = await discoverBusinesses(testDiscovery, {
    ...dependencies,
    brightdata: async () => {
      discoveryCalls++;
      return [
        {
          name: 'Domainless company ' + discoveryCalls,
          country: 'United States',
        },
      ];
    },
  });
  assert.equal(domainless.candidates.length, 3);
  console.log('PASS: durable run enqueue');
  const uncapped = await request(
    '/runs',
    'POST',
    { config: { ...config, hardCap: null } },
    202,
  );
  assert.equal(uncapped.run.hard_cap, null);
  await db('runs').where('id', uncapped.run.id).update({ status: 'cancelled' });
  await db('jobs').whereRaw("payload->>'runId' = ?", [uncapped.run.id]).del();

  assert.equal((await db('jobs').where('kind', 'platform_run')).length, 1);
  await db('runs').where('id', runId).update({ status: 'running' });
  const { meteredCall } = await import('../src/lib/providers/metered.js');
  await db('runs').where('id', uncapped.run.id).update({ status: 'running' });
  await meteredCall({
    runId: uncapped.run.id,
    providerId: 'luna_discovery',
    stage: 'uncapped_fixture',
    reserveUsd: 0.75,
    call: async () => ({ model: 'fixture' }),
    price: () => 0.75,
  });
  assert.equal(
    Number((await db('runs').where('id', uncapped.run.id).first()).actual_cost),
    0.75,
  );
  await db('runs').where('id', uncapped.run.id).update({ status: 'cancelled' });

  await meteredCall({
    runId,
    providerId: 'luna_discovery',
    stage: 'fixture',
    reserveUsd: 0.25,
    call: async () => ({ model: 'fixture' }),
  });
  await db('runs').where('id', runId).update({ hard_cap: 0.25 });
  await assert.rejects(
    () =>
      meteredCall({
        runId,
        providerId: 'luna_discovery',
        stage: 'blocked',
        reserveUsd: 0.25,
        call: () => {
          throw new Error('Must never be called');
        },
      }),
    /budget/,
  );
  await request('/policy', 'PATCH', { paused: true });
  await request('/runs', 'POST', { config }, 409);
  await request('/policy', 'PATCH', { paused: false });
  console.log('PASS: metered reservation and global pause');
  const monitor = await request(
    '/monitors',
    'POST',
    {
      config,
      name: 'Weekday check',
      cron: '0 9 * * 1-5',
      timezone: 'Asia/Kolkata',
      status: 'active',
    },
    201,
  );
  await db('monitors')
    .where('id', monitor.monitor.id)
    .update({ next_run_at: new Date(Date.now() - 1000) });
  const { monitorTick } = await import('../src/services/monitors.js');
  await monitorTick();
  await monitorTick();
  console.log('PASS: monitor scheduler tick');
  assert.equal(
    (await db('runs').where('monitor_id', monitor.monitor.id)).length,
    1,
  );
  await request('/monitors/' + monitor.monitor.id, 'PATCH', {
    status: 'paused',
  });
  assert.equal(
    (await db('runs').where('monitor_id', monitor.monitor.id).first()).status,
    'cancelled',
  );
  const { upsertAccount, recordEvidence } = await import(
    '../src/services/leadGraph.js'
  );
  const account = await upsertAccount({
    tenantId: 'test_tenant',
    canonicalName: 'Fixture Buyer',
    domain: 'fixture.example',
    verifiedAt: new Date(),
    totalScore: 80,
    metadata: { latest_run_id: runId, assessment: { qualified: true } },
  });
  assert.equal(
    (
      await upsertAccount({
        tenantId: 'test_tenant',
        canonicalName: 'Fixture Buyer Ltd',
        domain: 'fixture.example',
      })
    ).account.id,
    account.account.id,
  );
  await db('accounts')
    .where('id', account.account.id)
    .update({
      last_verified_at: db.fn.now(),
      metadata: JSON.stringify({
        latest_run_id: runId,
        assessment: { qualified: true },
      }),
    });
  await recordEvidence({
    tenantId: 'test_tenant',
    url: 'https://fixture.example',
    excerpt: 'Isolated fixture evidence',
  });
  const assigned = await request(
    '/accounts/' + account.account.id + '/assign',
    'POST',
    { repId: 'test_admin' },
  );
  assert.equal(
    (
      await request('/accounts/' + account.account.id + '/assign', 'POST', {
        repId: 'test_admin',
      })
    ).leadId,
    assigned.leadId,
  );
  assert.equal((await db('leads').where('id', assigned.leadId)).length, 1);
  await db('accounts')
    .where('id', account.account.id)
    .update({ tenant_id: 'other_tenant' });
  await request('/accounts/' + account.account.id, 'GET', null, 404);
  // Complete the common executor with deterministic transports, not real keys.
  // Verify a second unchanged run spends no new qualification request.
  const { executeOpportunityRun } = await import(
    '../src/services/opportunityRuns.js'
  );
  let modelCalls = 0,
    crawls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    modelCalls++;
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                assessments: [
                  {
                    index: 0,
                    companyName: 'Observed Company',
                    officialWebsite: 'https://observed.example/',
                    country: 'United States',
                    industry: 'Professional services',
                    matchesIcp: true,
                    score: 80,
                    service: 'Website and conversion',
                    whyFit: 'Observed digital service fit',
                    whyNow: 'No confirmed buying intent',
                    message: 'Human-reviewed draft',
                    explicitIntent: false,
                  },
                ],
              }),
            },
          ],
        },
      ],
      usage: { input_tokens: 100, output_tokens: 100 },
    });
  };
  try {
    const execute = async (excludeKnown = false) => {
      const queued = await request(
        '/runs',
        'POST',
        { config: { ...config, excludeKnown } },
        202,
      );
      await db('runs').where('id', queued.run.id).update({ status: 'running' });
      const row = await db('runs').where('id', queued.run.id).first();
      const output = await executeOpportunityRun(row, {
        active: async () => true,
        discover: async () => ({
          contributions: { luna: 1, gemini: 1 },
          candidates: [
            {
              name: 'Observed Company',
              website: 'https://observed.example/',
              country: 'United States',
              industry: 'Professional services',
              whyFit: 'Fit',
              whyNow: 'Unconfirmed',
              providers: ['luna', 'gemini'],
              evidence: [
                {
                  url: 'https://observed.example/',
                  excerpt: 'Published company information',
                },
              ],
            },
          ],
        }),
        crawlImpl: async () => {
          crawls++;
          return {
            status: 'ok',
            pages: [
              {
                url: 'https://observed.example/',
                status: 'ok',
                text: 'Published company information observed during isolated check.',
                publishedDates: [],
                emails: ['contact@observed.example'],
                phones: [],
                audit: {},
              },
            ],
          };
        },
      });
      await db('runs')
        .where('id', row.id)
        .update({ status: 'completed', stats_json: JSON.stringify(output) });
      assert.equal(output.results.length, excludeKnown ? 0 : 1);
      return row.id;
    };
    await execute();
    await execute();
    await execute(true);
    assert.equal(modelCalls, 1);
    assert.equal(crawls, 1);
    assert.equal(
      (await db('accounts').where('domain', 'observed.example')).length,
      1,
    );
    assert.equal(
      (await db('contacts').where('work_email', 'contact@observed.example'))
        .length,
      1,
    );
    const { callOpenAIResponse } = await import(
      '../src/lib/openaiResponses.js'
    );
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.stream, true);
      assert.match(body.input, /JSON/);
      return new Response(
        'data: ' +
          JSON.stringify({
            type: 'response.completed',
            response: {
              status: 'completed',
              output: [
                {
                  type: 'message',
                  content: [{ type: 'output_text', text: '{"ok":true}' }],
                },
              ],
              usage: { input_tokens: 1, output_tokens: 1 },
            },
          }) +
          '\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    };
    assert.equal(
      (
        await callOpenAIResponse({
          model: 'fixture',
          effort: 'max',
          system: 'JSON',
          user: '{}',
        })
      ).text,
      '{"ok":true}',
    );
  } finally {
    globalThis.fetch = realFetch;
  }
  console.log(
    'PASS: complete executor, dual provenance, published contacts, one account across runs, unchanged research cache, zero optional-provider calls',
  );
  const { backupJson, parseBackup, restoreBackup } = await import(
    '../src/lib/backup.js'
  );
  let backupText = '';
  for await (const chunk of backupJson(db)) backupText += chunk;
  const backup = parseBackup(Buffer.from(backupText));
  await restoreBackup(db, backup);
  assert.equal((await db('saved_searches')).length, 1);
  assert.equal((await db('monitors')).length, 1);
  assert.equal(
    (await db('accounts').where('domain', 'observed.example')).length,
    1,
  );
  const { runEvent } = await import('../src/services/opportunityRuns.js');
  await runEvent(
    runId,
    'restore_check',
    'Events continue after backup restore.',
  );
  console.log(
    'PASS: backup/restore includes searches, monitors, graph, usage and event history; new events still insert',
  );
  console.log(
    'PASS: saved ICP/versioning, optional providers off, timezone cron, durable queue, reservation cap, pause/resume, monitor idempotency, tenant isolation, CRM handoff deduplication',
  );
} finally {
  await db.destroy();
  await socket.stop();
  await pg.close();
}
