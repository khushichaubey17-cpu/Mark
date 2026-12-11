import base from '../knexfile.js';

const env = process.env.NODE_ENV === 'production' ? 'production' : 'development';

export default {
  ...base[env],
  migrations: {
    directory: './lead-migration/migrations',
    tableName: 'knex_lead_migrations',
    extension: 'js',
    loadExtensions: ['.js'],
  },
};
