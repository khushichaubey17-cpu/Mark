import { normalizeSourceUrl } from '../src/lib/opportunities/config.js';

export async function up(db) {
  await db.schema.createTable('platform_policies', (t) => {
    t.uuid('id').notNullable().unique().defaultTo(db.raw('gen_random_uuid()'));
    t.text('tenant_id').primary().references('tenants.id').onDelete('CASCADE');
    t.boolean('paused').notNullable().defaultTo(false);
    t.decimal('daily_cap', 12, 4).notNullable().defaultTo(10);
    t.decimal('monthly_cap', 12, 4).notNullable().defaultTo(50);
  });
  const policies = (await db('tenants').select('id')).map((t) => ({
    tenant_id: t.id,
  }));
  if (policies.length) await db('platform_policies').insert(policies);
  await db.schema.createTable('saved_searches', (t) => {
    t.text('id').primary();
    t.text('tenant_id')
      .notNullable()
      .references('tenants.id')
      .onDelete('CASCADE');
    t.text('name').notNullable();
    t.text('workspace').notNullable();
    t.integer('version').notNullable().defaultTo(1);
    t.jsonb('config').notNullable();
    t.timestamps(true, true);
    t.index(['tenant_id', 'workspace']);
  });
  await db.schema.createTable('monitors', (t) => {
    t.text('id').primary();
    t.text('tenant_id')
      .notNullable()
      .references('tenants.id')
      .onDelete('CASCADE');
    t.text('search_id').references('saved_searches.id').onDelete('RESTRICT');
    t.text('name').notNullable();
    t.jsonb('config').notNullable();
    t.text('cron').notNullable();
    t.text('timezone').notNullable();
    t.text('status').notNullable().defaultTo('paused');
    t.timestamp('next_run_at', { useTz: true });
    t.text('last_run_id');
    t.text('last_error');
    t.decimal('daily_cap', 12, 4).notNullable();
    t.decimal('monthly_cap', 12, 4).notNullable();
    t.timestamps(true, true);
    t.index(['status', 'next_run_at']);
  });
  await db.schema.alterTable('runs', (t) => {
    t.text('monitor_id').references('monitors.id').onDelete('SET NULL');
  });
  await db.schema.createTable('run_events', (t) => {
    t.text('id').primary();
    t.text('run_id').notNullable().references('runs.id').onDelete('CASCADE');
    t.text('stage').notNullable();
    t.text('message').notNullable();
    t.jsonb('detail').notNullable().defaultTo('{}');
    t.timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(db.fn.now());
    t.index(['run_id', 'id']);
  });
  await db.schema.createTable('run_accounts', (t) => {
    t.uuid('id').notNullable().unique().defaultTo(db.raw('gen_random_uuid()'));
    t.text('run_id').references('runs.id').onDelete('CASCADE');
    t.text('account_id').references('accounts.id').onDelete('CASCADE');
    t.jsonb('assessment').notNullable();
    t.boolean('is_new').notNullable();
    t.primary(['run_id', 'account_id']);
  });
  await db.schema.createTable('platform_notifications', (t) => {
    t.text('id').primary();
    t.text('tenant_id')
      .notNullable()
      .references('tenants.id')
      .onDelete('CASCADE');
    t.text('run_id').references('runs.id').onDelete('CASCADE');
    t.text('message').notNullable();
    t.timestamp('read_at', { useTz: true });
    t.timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(db.fn.now());
  });
  await db.schema.createTable('crawl_cache', (t) => {
    t.uuid('id').notNullable().unique().defaultTo(db.raw('gen_random_uuid()'));
    t.text('tenant_id').references('tenants.id').onDelete('CASCADE');
    t.text('url');
    t.jsonb('result').notNullable();
    t.timestamp('fetched_at', { useTz: true })
      .notNullable()
      .defaultTo(db.fn.now());
    t.primary(['tenant_id', 'url']);
  });
  await db.raw(
    "CREATE UNIQUE INDEX accounts_workspace_domain_uq ON accounts(tenant_id, domain) WHERE domain IS NOT NULL AND jsonb_exists(metadata, 'latest_run_id')",
  );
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
        id: 'crawl4ai',
        name: 'Self-hosted Crawl4AI extraction',
        enabled: false,
        unit_rate: 0,
      },
    ])
    .onConflict('id')
    .ignore();
  await db('providers')
    .whereIn('id', [
      'brightdata_serp',
      'brightdata_unlocker',
      'brightdata_browser',
      'hunter_api',
    ])
    .update({ enabled: false });
  await db('providers')
    .where('id', 'direct_crawlee')
    .update({ name: 'Crawlee + Cheerio (public HTTP)' });
  await db('sources')
    .insert({
      id: 'legion_search',
      name: 'Source-backed business discovery',
      jurisdiction: 'GLOBAL',
      terms_status: 'ALLOW',
      is_active: true,
    })
    .onConflict('id')
    .ignore();
  // Repair legacy language maps without deleting records or changing publication dates.
  for (const row of await db('foreign_deals')
    .select('id', 'source_url')
    .where('source_url', 'like', '{%')) {
    const url = normalizeSourceUrl(row.source_url);
    if (url)
      await db('foreign_deals').where('id', row.id).update({ source_url: url });
  }
}

export async function down() {
  // Additive rollout: retain user searches, schedules, evidence and billing history.
}
