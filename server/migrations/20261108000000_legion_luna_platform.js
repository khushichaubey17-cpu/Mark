/**
 * Legion × Luna — Lead Intelligence & Outreach Platform
 * Migration: 20261108000000_legion_luna_platform.js
 *
 * Implements Section 9 schema:
 * accounts, account_aliases, sources, signals, evidence, icps, audits,
 * contacts, providers, runs, usage_events, watch_jobs, outreach, suppression, outcomes.
 */

export async function up(knex) {
  // 1. Alter foreign_deal_strategies.suggested_timeline to TEXT
  await knex.raw(`
    ALTER TABLE foreign_deal_strategies
    ALTER COLUMN suggested_timeline TYPE TEXT;
  `);

  // 2. accounts
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
      canonical_name VARCHAR(255) NOT NULL,
      domain VARCHAR(255),
      country VARCHAR(100) NOT NULL DEFAULT 'United States',
      sector VARCHAR(100),
      warmth_state VARCHAR(50) NOT NULL DEFAULT 'Cold',
      status VARCHAR(50) NOT NULL DEFAULT 'active',
      why_company TEXT,
      why_now TEXT,
      recommended_service TEXT,
      estimated_value DECIMAL(12, 2) DEFAULT 5000.00,
      fit_score INT DEFAULT 0,
      pain_score INT DEFAULT 0,
      intent_score INT DEFAULT 0,
      total_score INT DEFAULT 0,
      last_verified_at TIMESTAMPTZ,
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_accounts_domain ON accounts(domain);
    CREATE INDEX IF NOT EXISTS idx_accounts_warmth ON accounts(warmth_state);
    CREATE INDEX IF NOT EXISTS idx_accounts_tenant ON accounts(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_accounts_country ON accounts(country);
  `);

  // 3. account_aliases
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS account_aliases (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      alias VARCHAR(255) NOT NULL,
      source_id VARCHAR(100),
      matching_confidence FLOAT NOT NULL DEFAULT 1.0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_account_aliases_acc ON account_aliases(account_id);
    CREATE INDEX IF NOT EXISTS idx_account_aliases_alias ON account_aliases(alias);
  `);

  // 4. sources
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS sources (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      url TEXT,
      jurisdiction VARCHAR(100) NOT NULL DEFAULT 'GLOBAL',
      terms_status VARCHAR(50) NOT NULL DEFAULT 'ALLOW',
      allowed_methods JSONB NOT NULL DEFAULT '["GET"]'::jsonb,
      retention_rule TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // 5. evidence
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS evidence (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      excerpt TEXT NOT NULL,
      hash CHAR(64) NOT NULL,
      content_license VARCHAR(100) NOT NULL DEFAULT 'public_fair_use',
      ttl_seconds INT DEFAULT 2592000,
      provenance JSONB NOT NULL DEFAULT '{}',
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_evidence_hash ON evidence(hash);
  `);

  // 6. signals
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS signals (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      source_id VARCHAR(100) REFERENCES sources(id) ON DELETE SET NULL,
      evidence_id TEXT REFERENCES evidence(id) ON DELETE SET NULL,
      type VARCHAR(64) NOT NULL,
      occurred_at TIMESTAMPTZ,
      detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ,
      confidence FLOAT NOT NULL DEFAULT 0.8,
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_signals_acc ON signals(account_id);
    CREATE INDEX IF NOT EXISTS idx_signals_type ON signals(type);
  `);

  // 7. icps
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS icps (
      id TEXT PRIMARY KEY,
      version INT NOT NULL DEFAULT 1,
      market VARCHAR(100) NOT NULL DEFAULT 'US',
      service VARCHAR(255) NOT NULL,
      filters_json JSONB NOT NULL DEFAULT '{}',
      exclusions_json JSONB NOT NULL DEFAULT '{}',
      target_value DECIMAL(12, 2) NOT NULL DEFAULT 5000.00,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // 8. audits
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS audits (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      icp_id TEXT REFERENCES icps(id) ON DELETE SET NULL,
      score_json JSONB NOT NULL DEFAULT '{}',
      findings_json JSONB NOT NULL DEFAULT '[]',
      recommended_offer TEXT,
      model_version VARCHAR(100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_audits_acc ON audits(account_id);
  `);

  // 9. contacts
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255),
      role VARCHAR(255),
      work_email VARCHAR(255),
      phone VARCHAR(100),
      contact_channel VARCHAR(100) DEFAULT 'email',
      verification_status VARCHAR(50) NOT NULL DEFAULT 'unverified',
      source_id VARCHAR(100) REFERENCES sources(id) ON DELETE SET NULL,
      jurisdiction VARCHAR(100) DEFAULT 'US',
      do_not_contact BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_contacts_acc ON contacts(account_id);
    CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(work_email);
  `);

  // 10. providers
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS providers (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      pricing_version VARCHAR(50) NOT NULL DEFAULT 'v1.0',
      unit_rate DECIMAL(12, 6) NOT NULL DEFAULT 0.0,
      unit_type VARCHAR(50) NOT NULL DEFAULT 'request',
      credentials_ref VARCHAR(255),
      budget_config JSONB NOT NULL DEFAULT '{"monthly_cap": 100.0, "run_cap": 25.0}'::jsonb,
      policy JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // 11. runs
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
      engine VARCHAR(64) NOT NULL,
      config_json JSONB NOT NULL DEFAULT '{}',
      estimated_min DECIMAL(10, 4) NOT NULL DEFAULT 0.0,
      estimated_max DECIMAL(10, 4) NOT NULL DEFAULT 0.0,
      hard_cap DECIMAL(10, 4) NOT NULL DEFAULT 25.0,
      status VARCHAR(50) NOT NULL DEFAULT 'draft',
      actual_cost DECIMAL(10, 4) NOT NULL DEFAULT 0.0,
      candidates_found INT NOT NULL DEFAULT 0,
      candidates_qualified INT NOT NULL DEFAULT 0,
      stats_json JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_runs_engine ON runs(engine);
    CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
  `);

  // 12. usage_events
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS usage_events (
      id TEXT PRIMARY KEY,
      run_id TEXT REFERENCES runs(id) ON DELETE CASCADE,
      stage VARCHAR(100) NOT NULL,
      provider_id VARCHAR(100) REFERENCES providers(id) ON DELETE SET NULL,
      quantity DECIMAL(12, 4) NOT NULL,
      unit VARCHAR(50) NOT NULL,
      unit_price DECIMAL(12, 6) NOT NULL,
      currency VARCHAR(10) NOT NULL DEFAULT 'USD',
      actual_cost DECIMAL(10, 4) NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_usage_events_run ON usage_events(run_id);
    CREATE INDEX IF NOT EXISTS idx_usage_events_provider ON usage_events(provider_id);
  `);

  // 13. watch_jobs
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS watch_jobs (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      source_id VARCHAR(100) REFERENCES sources(id) ON DELETE SET NULL,
      next_due TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_hash CHAR(64),
      retry_count INT NOT NULL DEFAULT 0,
      interval_hours INT NOT NULL DEFAULT 24,
      status VARCHAR(50) NOT NULL DEFAULT 'active',
      last_checked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_watch_jobs_next_due ON watch_jobs(status, next_due);
  `);

  // 14. outreach
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS outreach (
      id TEXT PRIMARY KEY,
      tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
      campaign_id TEXT,
      variant VARCHAR(50) NOT NULL DEFAULT 'v1',
      framework VARCHAR(100) NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      channel VARCHAR(50) NOT NULL DEFAULT 'email',
      approval_state VARCHAR(50) NOT NULL DEFAULT 'draft',
      approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      approved_at TIMESTAMPTZ,
      send_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      outcome VARCHAR(50) NOT NULL DEFAULT 'none',
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_outreach_approval ON outreach(approval_state);
    CREATE INDEX IF NOT EXISTS idx_outreach_account ON outreach(account_id);
  `);

  // 15. suppression
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS suppression (
      id TEXT PRIMARY KEY,
      normalized_target VARCHAR(255) NOT NULL UNIQUE,
      type VARCHAR(50) NOT NULL,
      reason VARCHAR(255) NOT NULL,
      scope VARCHAR(50) NOT NULL DEFAULT 'global',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_suppression_target ON suppression(normalized_target);
  `);

  // 16. outcomes
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS outcomes (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      outreach_id TEXT REFERENCES outreach(id) ON DELETE SET NULL,
      meeting BOOLEAN NOT NULL DEFAULT FALSE,
      proposal BOOLEAN NOT NULL DEFAULT FALSE,
      won_lost VARCHAR(50) NOT NULL DEFAULT 'pending',
      value DECIMAL(12, 2) DEFAULT 0.00,
      currency VARCHAR(10) NOT NULL DEFAULT 'USD',
      date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_outcomes_account ON outcomes(account_id);
  `);

  // 17. Seed Default Providers (Direct & Playwright ON, Paid OFF)
  await knex('providers').insert([
    {
      id: 'direct_crawlee',
      name: 'Direct HTTP + Crawlee / Cheerio',
      enabled: true,
      pricing_version: 'v1.0',
      unit_rate: 0.000000,
      unit_type: 'request',
      credentials_ref: null,
      budget_config: JSON.stringify({ monthly_cap: 0, run_cap: 0 }),
      policy: JSON.stringify({ allowed_domains: '*', rate_limit_rps: 5 }),
    },
    {
      id: 'playwright_local',
      name: 'Local Playwright Headless Browser',
      enabled: true,
      pricing_version: 'v1.0',
      unit_rate: 0.000000,
      unit_type: 'request',
      credentials_ref: null,
      budget_config: JSON.stringify({ monthly_cap: 0, run_cap: 0 }),
      policy: JSON.stringify({ max_concurrency: 2, timeout_ms: 30000 }),
    },
    {
      id: 'brightdata_serp',
      name: 'Bright Data SERP API',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 0.001500, // $1.50 per 1,000 successful requests
      unit_type: 'request',
      credentials_ref: 'BRIGHTDATA_API_KEY',
      budget_config: JSON.stringify({ monthly_cap: 50.0, run_cap: 10.0 }),
      policy: JSON.stringify({ engine: 'google', country: 'us' }),
    },
    {
      id: 'brightdata_unlocker',
      name: 'Bright Data Web Unlocker / Crawl',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 0.001500, // $1.50 per 1,000 successful results
      unit_type: 'request',
      credentials_ref: 'BRIGHTDATA_API_KEY',
      budget_config: JSON.stringify({ monthly_cap: 30.0, run_cap: 5.0 }),
      policy: JSON.stringify({ escalation_only: true }),
    },
    {
      id: 'brightdata_browser',
      name: 'Bright Data Browser API',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 8.000000, // $8 per GB
      unit_type: 'gb',
      credentials_ref: 'BRIGHTDATA_API_KEY',
      budget_config: JSON.stringify({ monthly_cap: 20.0, run_cap: 5.0 }),
      policy: JSON.stringify({ bandwidth_hard_cap_mb: 250 }),
    },
    {
      id: 'decodo_residential',
      name: 'Decodo Residential Proxy PAYG',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 4.000000, // $4 per GB
      unit_type: 'gb',
      credentials_ref: 'DECODO_PROXY_URL',
      budget_config: JSON.stringify({ monthly_cap: 25.0, run_cap: 5.0 }),
      policy: JSON.stringify({ payg: true }),
    },
    {
      id: 'oxylabs_residential',
      name: 'Oxylabs Residential Proxy',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 6.000000, // $6 per GB
      unit_type: 'gb',
      credentials_ref: 'OXYLABS_PROXY_URL',
      budget_config: JSON.stringify({ monthly_cap: 25.0, run_cap: 5.0 }),
      policy: JSON.stringify({ reliability_fallback: true }),
    },
    {
      id: 'google_places',
      name: 'Google Places API (Verification / Openings)',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 0.020000, // per details request
      unit_type: 'request',
      credentials_ref: 'GOOGLE_PLACES_API_KEY',
      budget_config: JSON.stringify({ monthly_cap: 30.0, run_cap: 5.0 }),
      policy: JSON.stringify({ no_bulk_export: true }),
    },
    {
      id: 'hunter_api',
      name: 'Hunter.io Contact Finder & Verifier',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 0.050000, // $50/1k searches = $0.05 per successful find
      unit_type: 'search_credit',
      credentials_ref: 'HUNTER_API_KEY',
      budget_config: JSON.stringify({ monthly_cap: 40.0, run_cap: 10.0 }),
      policy: JSON.stringify({ qualified_leads_only: true }),
    },
    {
      id: 'smartlead',
      name: 'Smartlead Outreach Engine',
      enabled: false,
      pricing_version: 'v1.0',
      unit_rate: 39.000000, // $39 / month
      unit_type: 'month',
      credentials_ref: 'SMARTLEAD_API_KEY',
      budget_config: JSON.stringify({ monthly_cap: 39.0, run_cap: 0 }),
      policy: JSON.stringify({ human_approval_required: true }),
    },
  ]).onConflict('id').ignore();

  // 18. Seed Default Sources
  await knex('sources').insert([
    {
      id: 'direct_web',
      name: 'Company Official Websites',
      url: 'https://*',
      jurisdiction: 'GLOBAL',
      terms_status: 'ALLOW',
      allowed_methods: JSON.stringify(['GET', 'HEAD']),
      retention_rule: 'Retain observed factual evidence and excerpt',
      is_active: true,
    },
    {
      id: 'mca_india',
      name: 'MCA / Data.gov.in Master Data',
      url: 'https://data.gov.in',
      jurisdiction: 'IN',
      terms_status: 'ALLOW',
      allowed_methods: JSON.stringify(['GET']),
      retention_rule: 'Entity verification; incorporation date distinct from opening date',
      is_active: true,
    },
    {
      id: 'cppp_gem',
      name: 'CPPP & GeM Public Tenders',
      url: 'https://eprocure.gov.in',
      jurisdiction: 'IN',
      terms_status: 'ALLOW',
      allowed_methods: JSON.stringify(['GET']),
      retention_rule: 'Public procurement tender tracking and scope retention',
      is_active: true,
    },
    {
      id: 'reddit_intent',
      name: 'Reddit Business Intent Channels',
      url: 'https://www.reddit.com',
      jurisdiction: 'US',
      terms_status: 'ALLOW',
      allowed_methods: JSON.stringify(['GET']),
      retention_rule: 'Public project request threads and client requirements',
      is_active: true,
    },
    {
      id: 'hn_intent',
      name: 'Hacker News Freelance & Project Intent',
      url: 'https://news.ycombinator.com',
      jurisdiction: 'GLOBAL',
      terms_status: 'ALLOW',
      allowed_methods: JSON.stringify(['GET']),
      retention_rule: 'Public hiring and project solicitations',
      is_active: true,
    },
  ]).onConflict('id').ignore();

  // 19. Seed Primary P0 US Pilot ICP
  await knex('icps').insert([
    {
      id: 'icp_us_pilot_v1',
      version: 1,
      market: 'US',
      service: 'Conversion-Focused Website & Booking/Lead Funnel',
      filters_json: JSON.stringify({
        countries: ['United States'],
        target_business: 'Independent multi-location or premium local-service businesses',
        revenue_drivers: ['online bookings', 'inquiries', 'lead forms', 'quote requests'],
        target_deal_min: 5000,
        target_deal_max: 12000,
        disqualifiers: ['tiny sole-proprietor no budget', 'gigantic multi-year procurement enterprise'],
      }),
      exclusions_json: JSON.stringify({
        national_chains: true,
        cleared_defense_contracts: true,
      }),
      target_value: 6500.00,
      active: true,
    },
    {
      id: 'icp_india_newbiz_v1',
      version: 1,
      market: 'IN',
      service: 'Launch Presence & High-Conversion Digital Stack',
      filters_json: JSON.stringify({
        countries: ['India'],
        events: ['incorporated', 'opening_soon', 'newly_opened', 'expanding', 'procurement_intent'],
        target_deal_min: 75000,
        currency: 'INR',
      }),
      exclusions_json: JSON.stringify({}),
      target_value: 150000.00,
      active: true,
    },
  ]).onConflict('id').ignore();
}

export async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS outcomes CASCADE;
    DROP TABLE IF EXISTS suppression CASCADE;
    DROP TABLE IF EXISTS outreach CASCADE;
    DROP TABLE IF EXISTS watch_jobs CASCADE;
    DROP TABLE IF EXISTS usage_events CASCADE;
    DROP TABLE IF EXISTS runs CASCADE;
    DROP TABLE IF EXISTS providers CASCADE;
    DROP TABLE IF EXISTS contacts CASCADE;
    DROP TABLE IF EXISTS audits CASCADE;
    DROP TABLE IF EXISTS icps CASCADE;
    DROP TABLE IF EXISTS signals CASCADE;
    DROP TABLE IF EXISTS evidence CASCADE;
    DROP TABLE IF EXISTS sources CASCADE;
    DROP TABLE IF EXISTS account_aliases CASCADE;
    DROP TABLE IF EXISTS accounts CASCADE;
  `);
}
