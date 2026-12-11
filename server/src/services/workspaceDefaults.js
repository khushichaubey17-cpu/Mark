import knex from '../db/knex.js';

// Old backups predate the workspace control plane. Restore missing system rows,
// never overwrite an operator's disabled provider or rate card.
export async function ensureWorkspaceDefaults(tenantId, db = knex) {
  await db('platform_policies')
    .insert({ tenant_id: tenantId })
    .onConflict('tenant_id')
    .ignore();
  await db('providers')
    .insert([
      {
        id: 'luna_discovery',
        name: 'Luna discovery and identity resolution',
        enabled: true,
        unit_rate: 0.25,
      },
      {
        id: 'gemini_discovery',
        name: 'Gemini grounded discovery cascade',
        enabled: true,
        unit_rate: 0.25,
      },
      {
        id: 'direct_crawlee',
        name: 'Crawlee + Cheerio (public HTTP)',
        enabled: true,
        unit_rate: 0,
      },
      {
        id: 'llm_research',
        name: 'Configured model: source research',
        enabled: true,
        unit_rate: 0.25,
      },
      {
        id: 'llm_reasoning',
        name: 'Configured model: assessment and drafts',
        enabled: true,
        unit_rate: 0.25,
      },
      {
        id: 'brightdata_serp',
        name: 'Bright Data SERP API',
        enabled: false,
        unit_rate: 0.0015,
      },
      {
        id: 'brightdata_unlocker',
        name: 'Bright Data Web Unlocker',
        enabled: false,
        unit_rate: 0.0015,
      },
      {
        id: 'hunter_api',
        name: 'Hunter contact lookup',
        enabled: false,
        unit_rate: 0.1,
      },
      {
        id: 'playwright_local',
        name: 'Local Playwright renderer',
        enabled: false,
        unit_rate: 0,
      },
      {
        id: 'crawl4ai',
        name: 'Self-hosted Crawl4AI extraction',
        enabled: false,
        unit_rate: 0,
      },
    ])
    .onConflict('id')
    .ignore();
  await db('sources')
    .insert([
      {
        id: 'legion_search',
        name: 'Source-backed business discovery',
        terms_status: 'ALLOW',
        is_active: true,
      },
      {
        id: 'direct_web',
        name: 'Public company websites',
        terms_status: 'ALLOW',
        is_active: true,
      },
    ])
    .onConflict('id')
    .ignore();
}
