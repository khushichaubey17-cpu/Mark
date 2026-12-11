export async function up(knex) {
  await knex.raw('ALTER TABLE runs ALTER COLUMN hard_cap DROP NOT NULL');
}
export async function down(knex) {
  // Preserve open-ended runs rather than silently assigning a spending cap.
  const row = await knex('runs').whereNull('hard_cap').first();
  if (row)
    throw new Error(
      'Cannot roll back while runs with no per-run allowance exist.',
    );
  await knex.raw('ALTER TABLE runs ALTER COLUMN hard_cap SET NOT NULL');
}
