export async function up(knex) {
  if (!(await knex.schema.hasTable('pool_companies'))) {
    await knex.schema.createTable('pool_companies', (t) => {
      t.text('website_host').primary();
      t.text('company');
      t.text('industry');
      t.text('sub_industry');
      t.text('revenue_raw');
      t.text('revenue_bucket').notNullable().defaultTo('unknown');
      t.text('employee_band');
      t.text('state');
      t.text('city');
      t.text('phone');
      t.integer('contacts').notNullable().defaultTo(0);
      t.text('segment').notNullable();
      t.text('status').notNullable().defaultTo('new');
      t.integer('score');
      t.integer('fit_score');
      t.integer('pain_score');
      t.integer('reach_score');
      t.integer('estimated_value');
      t.text('website_status');
      t.jsonb('findings').notNullable().defaultTo('[]');
      t.jsonb('decision_maker');
      t.jsonb('pitch');
      t.text('reason');
      t.text('account_id');
      t.text('tenant_id');
      t.timestamp('claimed_at', { useTz: true });
      t.timestamp('audited_at', { useTz: true });
      t.timestamp('promoted_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).defaultTo(knex.fn.now());
    });
    await knex.raw('CREATE INDEX pool_companies_queue_idx ON pool_companies (segment, status)');
    await knex.raw('CREATE INDEX pool_companies_status_idx ON pool_companies (status, score DESC)');
    await knex.raw('CREATE INDEX pool_companies_audited_idx ON pool_companies (audited_at) WHERE audited_at IS NOT NULL');
    await knex.raw('CREATE INDEX pool_companies_account_idx ON pool_companies (account_id) WHERE account_id IS NOT NULL');
    await knex.raw('CREATE INDEX pool_companies_promoted_idx ON pool_companies (promoted_at) WHERE promoted_at IS NOT NULL');
  }

  if (!(await knex.schema.hasTable('prospector_state'))) {
    await knex.schema.createTable('prospector_state', (t) => {
      t.text('tenant_id').primary();
      t.boolean('enabled').notNullable().defaultTo(false);
      t.integer('daily_audit_cap').notNullable().defaultTo(300);
      t.integer('daily_promote_cap').notNullable().defaultTo(20);
      t.integer('min_score').notNullable().defaultTo(62);
      t.text('handoff').notNullable().defaultTo('leados');
      t.jsonb('focus').notNullable().defaultTo('{}');
      t.text('last_error');
      t.timestamp('last_tick_at', { useTz: true });
      t.timestamp('updated_at', { useTz: true }).defaultTo(knex.fn.now());
    });
  }

  if (!(await knex.schema.hasTable('prospector_meta'))) {
    await knex.schema.createTable('prospector_meta', (t) => {
      t.text('key').primary();
      t.jsonb('value').notNullable().defaultTo('{}');
      t.timestamp('updated_at', { useTz: true }).defaultTo(knex.fn.now());
    });
  }

  if (await knex.schema.hasTable('sources')) {
    await knex('sources')
      .insert({
        id: 'contact_pool',
        name: 'Imported contact database',
        jurisdiction: 'US',
        terms_status: 'ALLOW',
        retention_rule: 'Purchased B2B list; verify every address before sending',
      })
      .onConflict('id')
      .ignore();
  }
}

export async function down(knex) {
  if (await knex.schema.hasTable('sources')) await knex('sources').where({ id: 'contact_pool' }).del().catch(() => {});
  await knex.schema.dropTableIfExists('prospector_meta');
  await knex.schema.dropTableIfExists('prospector_state');
  await knex.schema.dropTableIfExists('pool_companies');
}
