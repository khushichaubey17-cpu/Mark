import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeReoon, sendableGrade, verifierConfigured, verifyEmail } from './emailVerify.js';

test('Reoon verdicts map to the grades Sellbird uses', () => {
  assert.equal(gradeReoon({ status: 'safe' }), 'verified');
  assert.equal(gradeReoon({ status: 'catch_all', is_catch_all: true }), 'risky');
  assert.equal(gradeReoon({ status: 'role_account', is_deliverable: true }), 'verified');
  assert.equal(gradeReoon({ status: 'role_account', is_deliverable: false }), 'unknown');
  for (const s of ['invalid', 'disabled', 'disposable', 'spamtrap', 'inbox_full']) assert.equal(gradeReoon({ status: s }), 'invalid');
  assert.equal(gradeReoon({ status: 'unknown' }), 'unknown');
  assert.equal(gradeReoon(null), 'unknown');
});

test('only verified goes by default; catch-all only when allowed', () => {
  assert.equal(sendableGrade('verified', {}), true);
  assert.equal(sendableGrade('risky', {}), false);
  assert.equal(sendableGrade('risky', { OUTREACH_SEND_RISKY: 'true' }), true);
  assert.equal(sendableGrade('unknown', { OUTREACH_SEND_RISKY: 'true' }), false);
  assert.equal(sendableGrade('invalid', { OUTREACH_SEND_RISKY: 'true' }), false);
});

test('one power-mode request per check; failures are honest unknowns', async () => {
  const urls = [];
  const ok = async (url) => { urls.push(url); return { ok: true, json: async () => ({ status: 'safe' }) }; };
  const result = await verifyEmail('dana@clinic.test', { env: { REOON_API_KEY: 'k' }, fetchImpl: ok });
  assert.deepEqual(result, { grade: 'verified', status: 'safe' });
  const sent = new URL(urls[0]);
  assert.equal(sent.searchParams.get('email'), 'dana@clinic.test');
  assert.equal(sent.searchParams.get('mode'), 'power');

  assert.equal((await verifyEmail('a@b.test', { env: { REOON_API_KEY: 'k' }, fetchImpl: async () => ({ ok: false, status: 429 }) })).grade, 'unknown');
  assert.equal((await verifyEmail('a@b.test', { env: { REOON_API_KEY: 'k' }, fetchImpl: async () => { throw new Error('down'); } })).grade, 'unknown');
  assert.deepEqual(await verifyEmail('a@b.test', { env: {} }), { grade: 'unknown', status: 'not_configured' });
  assert.equal(verifierConfigured({ REOON_API_KEY: ' ' }), false);
});
