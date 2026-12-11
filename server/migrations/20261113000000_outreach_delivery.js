/**
 * Outreach now really sends (SMTP), so each row records how it went out and
 * the Message-ID the mail server gave it, for matching replies later.
 */
export async function up(knex) {
  const hasProvider = await knex.schema.hasColumn('outreach', 'provider');
  const hasMessageId = await knex.schema.hasColumn('outreach', 'message_id');
  if (hasProvider && hasMessageId) return;
  await knex.schema.alterTable('outreach', (t) => {
    if (!hasProvider) t.string('provider', 50);
    if (!hasMessageId) t.text('message_id');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('outreach', (t) => {
    t.dropColumn('message_id');
    t.dropColumn('provider');
  });
}
