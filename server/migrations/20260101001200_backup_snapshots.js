/**
 * Backups kept inside the database.
 *
 * Each row is one whole-database backup: the same zip of per-table CSVs that
 * Settings > System downloads (lib/backup.js csvBackupZip). Saved daily, when
 * the app starts after a deploy or restart, before every restore, and by hand.
 *
 * Deliberately outside everything a restore or the cleanup touches: no tenant
 * foreign key (a restore truncates tenants with CASCADE), not in BACKUP_TABLES
 * (a backup does not contain older backups), not in maintenance. Only the
 * retention in services/backups.js ever deletes one.
 *
 * These protect against mistakes - a bad restore, a cleanup gone wrong, leads
 * deleted by hand. They share the database's volume, so they do not survive
 * losing it; the downloaded zip does.
 */
export async function up(knex) {
  await knex.schema.createTable('backup_snapshots', (t) => {
    t.text('id').primary();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.text('trigger').notNullable();     // manual | daily | startup | before_restore
    t.text('schema');                    // newest migration when it was taken
    t.jsonb('counts').notNullable().defaultTo('{}');
    t.integer('bytes').notNullable();
    t.binary('data').notNullable();      // the zip
    t.text('note');
    t.index(['created_at']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('backup_snapshots');
}
