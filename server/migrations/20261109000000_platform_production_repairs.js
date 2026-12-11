export async function up(knex) {
  await knex.raw(`
    ALTER TABLE usage_events ALTER COLUMN actual_cost DROP NOT NULL;
    ALTER TABLE accounts ALTER COLUMN estimated_value DROP DEFAULT;
    ALTER TABLE watch_jobs ADD COLUMN IF NOT EXISTS last_content TEXT;
    ALTER TABLE watch_jobs ADD COLUMN IF NOT EXISTS etag TEXT;
    ALTER TABLE watch_jobs ADD COLUMN IF NOT EXISTS last_modified TEXT;
    ALTER TABLE watch_jobs ADD COLUMN IF NOT EXISTS last_error TEXT;
    ALTER TABLE evidence ADD COLUMN IF NOT EXISTS tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE;
    CREATE INDEX IF NOT EXISTS idx_runs_tenant_status ON runs(tenant_id, status);
  `);
  await knex('providers').insert([
    { id: 'llm_reasoning', name: 'Configured model: qualification and drafts', enabled: true, unit_rate: 0, unit_type: 'tokens', budget_config: JSON.stringify({ run_cap: 25, monthly_cap: 50 }) },
    { id: 'llm_research', name: 'Configured model: source research', enabled: true, unit_rate: 0, unit_type: 'tokens', budget_config: JSON.stringify({ run_cap: 25, monthly_cap: 50 }) },
  ]).onConflict('id').ignore();
  await knex('sources').insert({ id: 'foreign_deals_verified', name: 'Verified Foreign Deals source evidence', terms_status: 'ALLOW', is_active: true }).onConflict('id').ignore();
  // Preserve history, but keep known hard-coded fixtures out of real queues.
  const fixtures = ['apexorthopdx.com', 'blueridgehvacva.com', 'luminamedspaaustin.com', 'nirvanadental.in', 'sahyadriagro.co.in', 'mahadiscom.in', 'kalyanheritage.com'];
  await knex('accounts').whereIn('domain', fixtures).update({ status: 'needs_verification', warmth_state: 'Cold', last_verified_at: null,
    metadata: knex.raw("metadata || ?::jsonb", [JSON.stringify({ review_issue: 'Previous platform implementation inserted unverified sample findings. Verify independently before use.' })]) });
  await knex('accounts').whereRaw("metadata->>'foreign_deal_id' IS NULL").update({ status: 'needs_verification', warmth_state: 'Cold', last_verified_at: null });
  // All previous sends used a mock sender, including when Smartlead was enabled.
  await knex('outreach').where('approval_state', 'sent').update({ approval_state: 'delivery_unconfirmed', sent_at: null, error: 'Previous implementation did not call a delivery provider.' });
  await knex('foreign_deals').whereRaw("score_breakdown->'__research'->>'summary' = ?", ['Verified test listing'])
    .update({ status: knex.raw("CASE WHEN crm_lead_id IS NULL THEN 'PENDING_EVALUATION' ELSE status END"), last_verified_at: null,
      rejection_reason: 'Production verification bypass removed. Independent source verification required.' });
  await knex.raw('UPDATE outreach o SET tenant_id = a.tenant_id FROM accounts a WHERE o.account_id = a.id AND o.tenant_id IS NULL');
  await knex('usage_events').whereIn('stage', ['engine_a_india', 'engine_c_discovery', 'engine_b_watcher'])
    .update({ actual_cost: null, metadata: knex.raw("metadata || ?::jsonb", [JSON.stringify({ charge_status: 'legacy_unverified', note: 'Previous implementation used simulated request counts.' })]) });
  await knex('accounts').whereIn('id', knex('outreach').where('approval_state', 'delivery_unconfirmed').select('account_id'))
    .where('warmth_state', 'Engaged').update({ warmth_state: 'Cold' });
  await knex('watch_jobs').whereIn('status', ['active', 'pending_setup']).update({ status: 'active', last_hash: null, last_content: null });
  await knex('providers').whereIn('id', ['playwright_local', 'brightdata_unlocker', 'brightdata_browser', 'hunter_api', 'smartlead', 'google_places', 'decodo_residential', 'oxylabs_residential']).update({ enabled: false });
}

export async function down(knex) {
  // Retain evidence and correction markers; rollback must not resurrect fake sends.
  await knex('providers').whereIn('id', ['llm_reasoning', 'llm_research']).update({ enabled: false });
}
