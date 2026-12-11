export async function up(knex) {
  if (!(await knex.schema.hasTable('contact_pool'))) {
    await knex.schema.createTable('contact_pool', (t) => {
      t.bigIncrements('id');
      t.text('dedupe_key').notNullable();
      t.text('first_name');
      t.text('last_name');
      t.text('title');
      t.text('company');
      t.text('address');
      t.text('city');
      t.text('state');
      t.text('postal_code');
      t.text('country_code');
      t.text('phone');
      t.text('phone_normalized');
      t.text('email');
      t.text('website');
      t.text('website_host');
      t.text('revenue_band');
      t.text('employee_band');
      t.text('industry');
      t.text('sub_industry');
      t.text('source_file');
      t.text('promoted_lead_id');
      t.timestamp('created_at', { useTz: true }).defaultTo(knex.fn.now());
    });
    await knex.raw('CREATE UNIQUE INDEX contact_pool_dedupe_uq ON contact_pool (dedupe_key)');
    await knex.raw('CREATE INDEX contact_pool_segment_idx ON contact_pool (country_code, industry, state)');
    await knex.raw('CREATE INDEX contact_pool_host_idx ON contact_pool (website_host) WHERE website_host IS NOT NULL');
  }

  if (!(await knex.schema.hasTable('contact_import_files'))) {
    await knex.schema.createTable('contact_import_files', (t) => {
      t.text('source_file').primary();
      t.text('status').notNullable().defaultTo('running');
      t.bigInteger('rows_read').defaultTo(0);
      t.bigInteger('rows_loaded').defaultTo(0);
      t.bigInteger('rows_duplicate').defaultTo(0);
      t.bigInteger('rows_rejected').defaultTo(0);
      t.text('error');
      t.timestamp('started_at', { useTz: true }).defaultTo(knex.fn.now());
      t.timestamp('finished_at', { useTz: true });
    });
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('contact_import_files');
  await knex.schema.dropTableIfExists('contact_pool');
}
