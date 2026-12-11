/**
 * Where the database lives, and whether it survives a redeploy.
 *
 * The container runs its own Postgres. Its files outlive the container only
 * when Coolify (or docker run -v) mounts a persistent volume at the data
 * directory; without one, Docker hands every new container a fresh anonymous
 * volume and the app starts empty after each deploy - every sweep, lead and
 * pipeline gone, while the old data sits orphaned on the host.
 *
 * docker-entrypoint.sh reads the container's mount table and passes what it
 * found in DATA_STORAGE. This turns it into something the UI can warn about.
 */

const KINDS = {
  named: { persistent: true, label: 'Persistent volume' },
  bind: { persistent: true, label: 'Host directory' },
  anonymous: { persistent: false, label: 'Temporary Docker volume' },
  container: { persistent: false, label: "Inside the container's own filesystem" },
  external: { persistent: true, label: 'External Postgres' },
};

export function storageStatus(env = process.env) {
  // The entrypoint sets EMBEDDED_PG to 1 or 0 in the container; outside one
  // (npm run dev) neither is set and the answer is honestly "not known".
  const embedded = env.EMBEDDED_PG === '1';
  const kind = env.EMBEDDED_PG === '0' ? 'external' : embedded ? (env.DATA_STORAGE || 'unknown') : 'unknown';
  const meta = KINDS[kind] || { persistent: null, label: 'Not known' };
  return {
    embedded,
    kind,
    label: meta.label,
    // true: survives a redeploy. false: the next redeploy starts empty. null: cannot tell (local dev, other hosts).
    persistent: meta.persistent,
    volume: env.DATA_VOLUME || null,
    mount: env.DATA_MOUNT || null,
    dataDir: embedded ? env.PGDATA || null : null,
    warning: meta.persistent === false
      ? 'The database is not on a persistent volume. The next redeploy will start with an empty database and every '
        + 'lead, sweep and pipeline will be gone. Download a backup now (Settings > System), then add a persistent volume '
        + 'mounted at ' + (env.PGDATA || '/var/lib/postgresql/data') + ' in Coolify, redeploy, and restore the backup.'
      : null,
  };
}

/**
 * When this database cluster was created, from the high half of its system
 * identifier (initdb's clock, in seconds). If that is always the time of the
 * latest deploy, the data is not surviving deploys - whatever the volume
 * detection says.
 */
export async function databaseFacts(knex) {
  const facts = { createdAt: null, sizeBytes: null, leads: null, sweeps: null };
  try {
    const r = await knex.raw('select to_timestamp((system_identifier >> 32)::float8) as created from pg_control_system()');
    facts.createdAt = r.rows[0]?.created || null;
  } catch { /* not allowed for every role on a managed Postgres */ }
  try {
    const r = await knex.raw('select pg_database_size(current_database())::bigint as size');
    facts.sizeBytes = Number(r.rows[0]?.size) || null;
  } catch { /* same */ }
  try {
    const [leads, sweeps] = await Promise.all([
      knex('leads').count('* as n').first(),
      knex('discovery_runs').count('* as n').first(),
    ]);
    facts.leads = Number(leads.n);
    facts.sweeps = Number(sweeps.n);
  } catch { /* the health check must not fail on this */ }
  return facts;
}
