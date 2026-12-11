/**
 * Feature ID: TL-AGENT-INTENT-001
 * Migration: 20261106000000_agent_intent_sources.js
 *
 * Adds author metadata, social handles, Luna execution trace,
 * and direct outreach message columns.
 */

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE foreign_deals
      ADD COLUMN IF NOT EXISTS author_handle VARCHAR(255),
      ADD COLUMN IF NOT EXISTS author_name VARCHAR(255),
      ADD COLUMN IF NOT EXISTS company_website TEXT,
      ADD COLUMN IF NOT EXISTS luna_execution_trace JSONB;
  `);

  await knex.raw(`
    ALTER TABLE foreign_deal_strategies
      ADD COLUMN IF NOT EXISTS outreach_direct_message TEXT;
  `);
}

export async function down(knex) {
  await knex.raw(`
    ALTER TABLE foreign_deals
      DROP COLUMN IF EXISTS author_handle,
      DROP COLUMN IF EXISTS author_name,
      DROP COLUMN IF EXISTS company_website,
      DROP COLUMN IF EXISTS luna_execution_trace;
  `);

  await knex.raw(`
    ALTER TABLE foreign_deal_strategies
      DROP COLUMN IF EXISTS outreach_direct_message;
  `);
}

