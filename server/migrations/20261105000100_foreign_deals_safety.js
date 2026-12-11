export async function up(knex) {
  await knex.schema.alterTable('foreign_deals', t => {
    t.text('crm_lead_id').references('id').inTable('leads').onDelete('SET NULL');
  });
  await knex.raw('ALTER TABLE foreign_deals DROP CONSTRAINT IF EXISTS foreign_deals_source_url_key');
  await knex.raw("CREATE UNIQUE INDEX foreign_deals_tenant_source_uq ON foreign_deals (COALESCE(tenant_id, ''), source_url)");
  await knex.raw('ALTER TABLE foreign_deal_audit_logs ALTER COLUMN estimated_cost_usd DROP DEFAULT');
  // Recover existing CRM relationships without deleting duplicate historical records.
  await knex.raw(`UPDATE foreign_deals fd SET crm_lead_id = (
    SELECT l.id FROM leads l WHERE l.source_url->>'foreign_deal_id' = fd.id::text
      AND (fd.tenant_id IS NULL OR l.tenant_id = fd.tenant_id)
    ORDER BY l.created_at, l.id LIMIT 1
  )`);
  // Older rows were timestamped "verified" by a schema default without source checks.
  await knex.raw(`UPDATE foreign_deals SET last_verified_at = NULL,
    status = CASE WHEN status = 'QUALIFIED' THEN 'PENDING_EVALUATION'::deal_status ELSE status END
    WHERE score_breakdown->'__research' IS NULL`);
}
export async function down(knex) {
  await knex.raw('DROP INDEX IF EXISTS foreign_deals_tenant_source_uq');
  await knex.schema.alterTable('foreign_deals', t => t.dropColumn('crm_lead_id'));
}
