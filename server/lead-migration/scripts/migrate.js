import knex from '../knex.js';

const rollback = process.argv.includes('--rollback');

try {
  const [batch, files] = rollback ? await knex.migrate.rollback() : await knex.migrate.latest();
  console.log(files.length ? `[lead-migration] ${rollback ? 'rolled back' : 'applied'} ${files.length} (batch ${batch})` : '[lead-migration] up to date');
} finally {
  await knex.destroy();
}
