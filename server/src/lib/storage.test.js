import test from 'node:test';
import assert from 'node:assert/strict';
import { storageStatus } from './storage.js';

const container = (extra) => ({ EMBEDDED_PG: '1', PGDATA: '/var/lib/postgresql/data', DATA_MOUNT: '/var/lib/postgresql/data', ...extra });

test('a temporary Docker volume is reported as not surviving a redeploy, with what to do', () => {
  const s = storageStatus(container({ DATA_STORAGE: 'anonymous', DATA_VOLUME: 'e4a542dff66a9f95144c41e45cbed14b967d6f9b7b8cf14671ab9f98b69a97d4' }));
  assert.equal(s.persistent, false);
  assert.match(s.warning, /next redeploy will start with an empty database/);
  assert.match(s.warning, /backup/);
  assert.match(s.warning, /\/var\/lib\/postgresql\/data/);
});

test('no volume at all is just as unsafe', () => {
  assert.equal(storageStatus(container({ DATA_STORAGE: 'container' })).persistent, false);
});

test('a named volume or a host directory survives', () => {
  for (const kind of ['named', 'bind']) {
    const s = storageStatus(container({ DATA_STORAGE: kind, DATA_VOLUME: 'abc-pgdata' }));
    assert.equal(s.persistent, true, kind);
    assert.equal(s.warning, null, kind);
  }
});

test('an external database is the provider\'s to keep', () => {
  const s = storageStatus({ EMBEDDED_PG: '0', DATABASE_URL: 'postgres://x' });
  assert.equal(s.kind, 'external');
  assert.equal(s.persistent, true);
});

test('outside the container nothing is claimed either way', () => {
  const s = storageStatus({ DATABASE_URL: 'postgres://localhost:5433/dudeai' });
  assert.equal(s.kind, 'unknown');
  assert.equal(s.persistent, null);
  assert.equal(s.warning, null);
});
