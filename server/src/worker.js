import { startPlatformScheduler, stopPlatformScheduler } from './services/platformRuns.js';
import knex from './db/knex.js';
import config from './config.js';
import { startWorker, stopWorker, releaseJobs, requeueStale } from './lib/queue.js';
import {
  startForeignDealsScheduler,
  stopForeignDealsScheduler,
} from './lib/foreignDeals/worker.js';

// Importing services registers their queue handlers
import './services/discovery.js';
import './services/enrichment.js';
import './services/appCheck.js';
import './services/foreignDeals.js';
import './services/prospector.js';

console.log('\n========================================');
console.log('  Tanz LeadAI - Background Worker Service');
console.log('========================================');

async function bootWorker() {
  try {
    await knex.raw('select 1');
    console.log('[worker] Connected to PostgreSQL');
  } catch (err) {
    console.error('[worker] Cannot reach Postgres:', err.message);
    process.exit(1);
  }

  await requeueStale();

  // 2. Start internal job queue worker
  startWorker({ concurrency: config.worker.concurrency || 2 });
  console.log(`[queue] Internal worker started (concurrency: ${config.worker.concurrency || 2})`);

  // 3. Start scheduler
  startForeignDealsScheduler();
  startPlatformScheduler();
  console.log('[scheduler] Foreign deals scheduled polling cadence active\n');
}

let shuttingDown = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[worker] Received ${sig}, shutting down gracefully...`);

    stopWorker();
    stopForeignDealsScheduler();
    stopPlatformScheduler();

    await releaseJobs().catch((e) => console.warn('[queue] Could not release jobs:', e.message));
    await knex.destroy().catch(() => {});

    console.log('[worker] Shutdown complete.');
    process.exit(0);
  });
}

bootWorker();

