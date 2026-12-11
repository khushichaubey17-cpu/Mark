/**
 * Module Specification: Foreign Deals Intelligence (TL-SALES-FOREIGN-001)
 * Migration: 20261105_foreign_deals_intelligence.sql
 */

export async function up(knex) {
  // 1. Create deal_status ENUM if it does not exist
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'deal_status') THEN
        CREATE TYPE deal_status AS ENUM (
          'PENDING_EVALUATION', 
          'QUALIFIED', 
          'REJECTED', 
          'ASSIGNED_TO_SALES', 
          'IN_DISCUSSION', 
          'CLOSED_WON', 
          'CLOSED_LOST'
        );
      END IF;
    END $$;
  `);

  // 2. foreign_deals table
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS foreign_deals (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
      source_platform VARCHAR(50) NOT NULL,
      source_url TEXT UNIQUE NOT NULL,
      external_id VARCHAR(255),
      content_hash CHAR(64) NOT NULL,
      
      -- Target Details
      project_title TEXT NOT NULL,
      client_name VARCHAR(255),
      company_name VARCHAR(255),
      country VARCHAR(100) NOT NULL,
      detected_timezone VARCHAR(50),
      contact_email VARCHAR(255),
      contact_url TEXT,
      
      -- Scope & Commercials
      raw_requirement TEXT NOT NULL,
      sanitized_description TEXT NOT NULL,
      service_category VARCHAR(64) NOT NULL,
      is_budget_disclosed BOOLEAN DEFAULT FALSE,
      disclosed_budget DECIMAL(12, 2),
      estimated_budget_min DECIMAL(12, 2),
      estimated_budget_max DECIMAL(12, 2),
      currency VARCHAR(10) DEFAULT 'USD',
      
      -- Evaluation
      deal_score INT NOT NULL,
      score_breakdown JSONB NOT NULL,
      status deal_status DEFAULT 'PENDING_EVALUATION',
      rejection_reason TEXT,
      
      -- Timestamps
      source_published_at TIMESTAMPTZ,
      last_verified_at TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // 3. foreign_deal_strategies table
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS foreign_deal_strategies (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      deal_id UUID NOT NULL REFERENCES foreign_deals(id) ON DELETE CASCADE,
      positioning_angle TEXT NOT NULL,
      recommended_tech_stack JSONB NOT NULL,
      recommended_price_quote TEXT NOT NULL,
      suggested_timeline VARCHAR(100) NOT NULL,
      outreach_cold_email TEXT NOT NULL,
      outreach_proposal_cover TEXT NOT NULL,
      identified_objections JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // 4. foreign_deal_audit_logs table
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS foreign_deal_audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      deal_id UUID REFERENCES foreign_deals(id) ON DELETE SET NULL,
      execution_stage VARCHAR(50) NOT NULL,
      model_invoked VARCHAR(50),
      prompt_tokens INT DEFAULT 0,
      completion_tokens INT DEFAULT 0,
      estimated_cost_usd DECIMAL(8, 5) DEFAULT 0.00000,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // 5. Indices
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_foreign_deals_status_score ON foreign_deals(status, deal_score DESC);`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_foreign_deals_hash ON foreign_deals(content_hash);`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_foreign_deals_tenant ON foreign_deals(tenant_id);`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_foreign_deals_created ON foreign_deals(created_at DESC);`);

  // 6. Row Level Security
  await knex.raw(`
    ALTER TABLE foreign_deals ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS tenant_isolation ON foreign_deals;
    CREATE POLICY tenant_isolation ON foreign_deals USING (
      current_setting('app.tenant_id', true) IS NULL
      OR current_setting('app.tenant_id', true) = ''
      OR tenant_id IS NULL
      OR tenant_id = current_setting('app.tenant_id', true)
    );
  `);
}

export async function down(knex) {
  await knex.raw('DROP POLICY IF EXISTS tenant_isolation ON foreign_deals');
  await knex.raw('DROP TABLE IF EXISTS foreign_deal_audit_logs CASCADE');
  await knex.raw('DROP TABLE IF EXISTS foreign_deal_strategies CASCADE');
  await knex.raw('DROP TABLE IF EXISTS foreign_deals CASCADE');
  await knex.raw('DROP TYPE IF EXISTS deal_status CASCADE');
}

