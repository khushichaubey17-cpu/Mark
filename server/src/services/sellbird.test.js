import { dbTest } from '../lib/integrationTestDb.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import knex from '../db/knex.js';
import {
  countryFromDomain,
  countryFromLocation,
  countryFromPhone,
  decideMail,
  excludeAccount,
  getMail,
  restoreAccount,
  getSellbirdOverview,
  listLinkedAccounts,
  nextWarmth,
  pushToSellbird,
  summarizeCompany,
  syncFromSellbird,
} from './sellbird.js';
import { saveAccountContact, upsertAccount } from './leadGraph.js';
import { addSuppression, approveOutreach, createOutreachDraft, sendOutreach } from './outreachEngine.js';

after(async () => { await knex.destroy().catch(() => {}); });

test('countryFromLocation reads US states, known cities and countries', () => {
  assert.equal(countryFromLocation('Austin, TX'), 'United States');
  assert.equal(countryFromLocation('Portland, OR 97201'), 'United States');
  assert.equal(countryFromLocation('Columbus, Ohio'), 'United States');
  assert.equal(countryFromLocation('Leeds'), 'United Kingdom');
  assert.equal(countryFromLocation('London, Ontario'), 'Canada');
  assert.equal(countryFromLocation('Dubai'), 'United Arab Emirates');
  assert.equal(countryFromLocation('Somewhere', 'International'), 'International');
  assert.equal(countryFromLocation('', 'International'), 'International');
  assert.equal(countryFromLocation('Bridge Street, Otley', null), null, 'unknown place, no guess');
});

test('countryFromPhone reads calling codes and unambiguous national formats', () => {
  assert.equal(countryFromPhone('+1 512-555-0100'), 'United States');
  assert.equal(countryFromPhone('(512) 555-0100'), 'United States');
  assert.equal(countryFromPhone('+44 161 555 0100'), 'United Kingdom');
  assert.equal(countryFromPhone('01615550100'), 'United Kingdom');
  assert.equal(countryFromPhone('+353 1 555 0100'), 'Ireland');
  assert.equal(countryFromPhone('0412 345 678'), null, 'ambiguous national number');
  assert.equal(countryFromPhone(''), null);
});

test('countryFromDomain reads country-code domains only', () => {
  assert.equal(countryFromDomain('bridgestreetdentalotley.co.uk'), 'United Kingdom');
  assert.equal(countryFromDomain('smile.com.au'), 'Australia');
  assert.equal(countryFromDomain('clinic.ca'), 'Canada');
  assert.equal(countryFromDomain('dentist.com'), null);
});

test('summarizeCompany and nextWarmth: forward only, replies win, opt-outs suppress', () => {
  const summary = summarizeCompany({
    id: 'c1',
    signals: [{ code: 'NO_ONLINE_BOOKING' }],
    contacts: [
      { email: 'a@x.test', email_status: 'risky', status: 'contacted', outbox: { by_status: { sent: 1 }, last_sent_at: '2026-11-10' } },
      { email: 'b@x.test', email_status: 'verified', status: 'replied', outbox: { by_status: { sent: 1, pending_review: 1 }, last_sent_at: '2026-11-12' },
        conversation: { stage: 'engaged', intent: 'interested', updated_at: '2026-11-12' } },
    ],
  });
  assert.equal(summary.best_email, 'verified');
  assert.equal(summary.sent, 2);
  assert.equal(summary.waiting, 1);
  assert.equal(summary.last_sent_at, '2026-11-12');
  assert.deepEqual(summary.signals, ['NO_ONLINE_BOOKING']);
  assert.equal(nextWarmth('Cold', summary), 'Opportunity');
  assert.equal(nextWarmth('Cold', { sent: 1 }), 'Engaged');
  assert.equal(nextWarmth('Opportunity', { sent: 1 }), 'Opportunity', 'never backwards');
  assert.equal(nextWarmth('Cold', { sent: 0 }), 'Cold');
  assert.equal(nextWarmth('Engaged', { opted_out: true, sent: 1 }), 'Suppressed');
  assert.equal(nextWarmth('Suppressed', { reply_intent: 'interested' }), 'Suppressed');
});

function fakeSellbird(state) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        state.calls.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
        let payload = { ok: true };
        if (req.url.startsWith('/api/leados/export')) {
          const offset = Number(new URL(req.url, 'http://x').searchParams.get('offset') || 0);
          payload = { ok: true, total: state.companies.length, companies: offset ? [] : state.companies,
            summary: { companies: state.companies.length, prospects: { contacted: 2, replied: 1 }, emails: { verified: 2 }, outbox: { sent: 3, pending_review: 1 } } };
        } else if (req.url === '/api/leados/import') {
          const companies = JSON.parse(body).companies;
          payload = { ok: true, imported: companies.length, created: companies.length,
            results: companies.map((c) => ({ ref: c.ref, ok: true, created: true, company_id: 'sb_' + c.ref, contacts: c.contacts })) };
        } else if (req.url === '/api/sending-mode') {
          payload = { mode: 'approval', provider: 'smtp', held: 0 };
        } else if (req.url === '/api/discover/providers') {
          payload = { providers: [{ key: 'osm', label: 'OpenStreetMap', kind: 'listings', cost_note: 'free', needs_key: false, configured: true }], default: 'osm' };
        } else if (req.url === '/api/leados/discover') {
          payload = { ok: true, running: false, report: null };
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

dbTest('push foreign accounts, sync them back, and keep LeadOS from emailing them too', async () => {
  const run = Math.random().toString(36).slice(2, 8);
  const tenant = await knex('tenants').orderBy('created_at').first();
  const state = { calls: [], companies: [] };
  const server = await fakeSellbird(state);
  const env = { ...process.env, SELLBIRD_URL: `http://127.0.0.1:${server.address().port}`, SELLBIRD_TOKEN: 'tok' };

  try {
    const { account: us } = await upsertAccount({ canonicalName: `Austin Smiles ${run}`, domain: `austin-${run}.test`, country: 'United States', tenantId: tenant.id, verifiedAt: new Date() });
    await saveAccountContact({ accountId: us.id, name: 'Dana Lee', role: 'Owner', workEmail: `dana@austin-${run}.test` });
    const { account: india } = await upsertAccount({ canonicalName: `Pune Dental ${run}`, domain: `pune-${run}.test`, country: 'India', tenantId: tenant.id });
    const { account: blocked } = await upsertAccount({ canonicalName: `Blocked ${run}`, domain: `blocked-${run}.test`, country: 'United Kingdom', tenantId: tenant.id });
    await addSuppression({ target: `blocked-${run}.test`, type: 'domain' });

    const pushed = await pushToSellbird({ tenantId: tenant.id, accountIds: [us.id, india.id, blocked.id], env });
    assert.equal(pushed.pushed, 1, 'only the foreign, unsuppressed account goes');
    const sent = state.calls.find((c) => c.url === '/api/leados/import').body.companies;
    assert.deepEqual(sent.map((c) => c.ref), [us.id]);
    assert.deepEqual(sent[0].contacts, [{ name: 'Dana Lee', title: 'Owner', email: `dana@austin-${run}.test` }]);
    const linked = await knex('accounts').where('id', us.id).first();
    assert.equal(linked.metadata.sellbird.company_id, 'sb_' + us.id);

    const again = await pushToSellbird({ tenantId: tenant.id, accountIds: [us.id], env });
    assert.equal(again.pushed, 0, 'a linked account is never pushed twice');

    // LeadOS's own sender steps aside for a Sellbird account.
    const draft = await createOutreachDraft({ accountId: us.id, tenantId: tenant.id });
    await approveOutreach(draft.id, { tenantId: tenant.id });
    await assert.rejects(sendOutreach(draft.id, { tenantId: tenant.id, env: { ...env, OUTREACH_POSTAL_ADDRESS: 'x', SMTP_ENABLED: 'true', SMTP_HOST: 'h', SMTP_FROM_ADDRESS: 'a@b.test' } }),
      (e) => e.status === 409 && /Sellbird is emailing this company/.test(e.message));

    state.companies = [
      { id: 'sb_' + us.id, external_id: 'leados:' + us.id, name: us.canonical_name, domain: us.domain, location: 'Austin, TX',
        signals: [{ code: 'NO_ONLINE_BOOKING' }],
        contacts: [{ id: 'p1', first_name: 'Dana', last_name: 'Lee', title: 'Owner', email: `dana@austin-${run}.test`, email_status: 'verified', status: 'replied',
          outbox: { by_status: { sent: 1 }, last_sent_at: '2026-11-12 09:00:00' }, conversation: { stage: 'engaged', intent: 'interested', updated_at: '2026-11-12' } }] },
      { id: 'sb_new', external_id: 'osm:node/1', name: `Leeds Law ${run}`, domain: `leeds-${run}.test`, location: 'Leeds', industry: 'law firm', website: `https://leeds-${run}.test`,
        signals: [], contacts: [{ id: 'p2', first_name: 'Sam', last_name: 'Roe', title: 'Partner', email: `sam@leeds-${run}.test`, email_status: 'risky', status: 'contacted',
          outbox: { by_status: { sent: 1 }, last_sent_at: '2026-11-11 10:00:00' }, conversation: null }] },
      { id: 'sb_nhs', external_id: 'osm:node/2', name: `Leeds Dental Institute ${run}`, domain: `dental-${run}.nhs.uk`, location: 'Leeds',
        signals: [{ code: 'NO_ONLINE_BOOKING' }], contacts: [] },
    ];

    const first = await syncFromSellbird({ tenantId: tenant.id, env });
    assert.equal(first.companies, 3);
    assert.equal(first.created, 2);
    assert.equal(first.warmed, 2);
    assert.equal(first.newlyExcluded, 1);
    const excludeCall = state.calls.find((c) => c.url === '/api/leados/exclude');
    assert.deepEqual(excludeCall.body, { domains: [`dental-${run}.nhs.uk`] }, 'Sellbird is told to drop the public body');

    const nhs = await knex('accounts').where('domain', `dental-${run}.nhs.uk`).first();
    assert.equal(nhs.status, 'rejected');
    assert.equal(nhs.metadata.excluded.code, 'public_body');

    const scored = await knex('accounts').where('id', us.id).first();
    assert.ok(scored.total_score >= 60, 'verified owner, no booking, interested reply: a strong account');
    assert.deepEqual(scored.metadata.sellbird.score.why.slice(0, 2), ['Verified email', 'Interested']);

    const warm = await knex('accounts').where('id', us.id).first();
    assert.equal(warm.warmth_state, 'Opportunity', 'an interested reply makes it an opportunity');
    assert.equal(warm.metadata.sellbird.reply_intent, 'interested');
    assert.equal(warm.metadata.sellbird.company_id, 'sb_' + us.id);
    const dana = await knex('contacts').where({ account_id: us.id, work_email: `dana@austin-${run}.test` });
    assert.equal(dana.length, 1, 'existing contact updated, not duplicated');
    assert.equal(dana[0].verification_status, 'verified');

    const leeds = await knex('accounts').where('domain', `leeds-${run}.test`).first();
    assert.equal(leeds.country, 'United Kingdom');
    assert.equal(leeds.warmth_state, 'Engaged');
    assert.equal(leeds.metadata.discovered_by, 'sellbird');
    assert.equal((await knex('contacts').where('account_id', leeds.id).first()).verification_status, 'risky');

    const second = await syncFromSellbird({ tenantId: tenant.id, env });
    assert.equal(second.created, 0, 'sync is idempotent');
    assert.equal(second.warmed, 0);
    assert.equal(second.contacts, 0);
    assert.equal(second.newlyExcluded, 0, 'an excluded company is told to Sellbird once');

    const listed = await listLinkedAccounts({ tenantId: tenant.id, limit: 500 });
    assert.ok(listed.some((a) => a.id === us.id && a.sellbird.reply_intent === 'interested' && a.score >= 60));
    assert.ok(!listed.some((a) => a.id === nhs.id), 'excluded accounts are kept out of the main list');
    const excluded = await listLinkedAccounts({ tenantId: tenant.id, limit: 500, view: 'excluded' });
    assert.ok(excluded.some((a) => a.id === nhs.id && a.excluded.code === 'public_body'));

    // A person overrules it; the override sticks through later syncs.
    await restoreAccount({ accountId: nhs.id, env });
    assert.deepEqual(state.calls.find((c) => c.url === '/api/leados/restore').body, { domains: [`dental-${run}.nhs.uk`] });
    await syncFromSellbird({ tenantId: tenant.id, env });
    const kept = await knex('accounts').where('id', nhs.id).first();
    assert.equal(kept.status, 'active');
    assert.equal(kept.metadata.excluded, undefined);

    // And by hand the other way.
    const leedsLaw = await knex('accounts').where('domain', `leeds-${run}.test`).first();
    await excludeAccount({ accountId: leedsLaw.id, reason: 'Already has a developer', env });
    const manual = await knex('accounts').where('domain', `leeds-${run}.test`).first();
    assert.equal(manual.status, 'rejected');
    assert.equal(manual.metadata.excluded.code, 'manual');

    const overview = await getSellbirdOverview({ tenantId: tenant.id, env });
    assert.equal(overview.connected, true);
    assert.equal(overview.totals.sent, 3);
    assert.equal(overview.totals.waiting, 1);
    assert.equal(overview.totals.replied, 1);
    assert.equal(overview.sending.mode, 'approval');
    assert.equal(overview.providers[0].free, true);
  } finally {
    server.close();
  }
});

dbTest('overview says offline instead of failing', async () => {
  const off = await getSellbirdOverview({ env: { SELLBIRD_URL: 'http://127.0.0.1:1', SELLBIRD_TOKEN: 'tok' } });
  assert.equal(off.connected, false);
  assert.equal(off.reason, 'unreachable');
  const unset = await getSellbirdOverview({ env: {} });
  assert.equal(unset.reason, 'not_configured');
});

dbTest('mail monitor: Sellbird outbox and replies plus LeadOS sends; approve passes through', async () => {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url });
      let payload = {};
      if (req.url === '/api/outbox') {
        payload = {
          paused: '',
          pending: [{ id: 'o1', status: 'pending_review', to_email: 'info@kcdental.test', subject: 'Booking at KC Dental', body: 'Hi Kyleen,', step: 1, kind: 'sequence',
            context: { contact: 'Kyleen Chen', contact_title: 'Founder', company: 'KC Dental', email_status: 'verified', website: 'https://kcdental.test' } }],
          approved: [{ id: 'o2', status: 'approved', to_email: 'a@b.test', subject: 'S', body: 'B', step: 1, send_at: '2026-11-14 09:00:00' }],
          sent: [{ id: 'o3', status: 'sent', to_email: 'c@d.test', subject: 'S2', body: 'B2', step: 2, sent_at: '2026-11-12 10:00:00' }],
          failed: [],
        };
      } else if (req.url === '/api/conversations') {
        payload = [{ id: 'c1', first_name: 'Sam', last_name: 'Roe', prospect_email: 'sam@law.test', company: 'Roe Law', intent: 'interested', stage: 'engaged', status: 'open',
          thread: [{ sender: 'prospect', content: 'Sounds good, call me Tuesday.', timestamp: '2026-11-12T10:00:00' }] }];
      } else if (req.url === '/api/outbox/o1/approve') {
        payload = { success: true };
      } else if (req.url === '/api/outbox/gone/reject') {
        payload = { success: false, message: "That email is already sending or sent, so it can't be rejected." };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = { SELLBIRD_URL: `http://127.0.0.1:${server.address().port}`, SELLBIRD_TOKEN: 'tok' };
  try {
    const mail = await getMail({ env });
    assert.equal(mail.connected, true);
    assert.equal(mail.pending[0].name, 'Kyleen Chen');
    assert.equal(mail.pending[0].company, 'KC Dental');
    assert.equal(mail.pending[0].title, 'Founder');
    assert.equal(mail.pending[0].emailStatus, 'verified');
    assert.equal(mail.scheduled[0].sendAt, '2026-11-14 09:00:00');
    assert.equal(mail.sent[0].step, 2);
    assert.deepEqual(mail.replies[0].thread, [{ from: 'prospect', text: 'Sounds good, call me Tuesday.', at: '2026-11-12T10:00:00' }]);
    assert.ok(Array.isArray(mail.leados), 'LeadOS sends ride along');

    assert.deepEqual(await decideMail({ id: 'o1', action: 'approve', env }), { id: 'o1', action: 'approve', ok: true });
    assert.ok(calls.some((c) => c.method === 'POST' && c.url === '/api/outbox/o1/approve'));
    await assert.rejects(decideMail({ id: 'gone', action: 'reject', env }), (e) => e.status === 409 && /already sending/.test(e.message));
    await assert.rejects(decideMail({ id: 'o1', action: 'send', env }), (e) => e.status === 400);
  } finally {
    server.close();
  }
  const offline = await getMail({ env: {} });
  assert.equal(offline.connected, false);
  assert.ok(Array.isArray(offline.leados));
});

dbTest('a company found by both engines stays one account, marked found by both', async () => {
  const run = Math.random().toString(36).slice(2, 8);
  const tenant = await knex('tenants').orderBy('created_at').first();
  const { account } = await upsertAccount({ canonicalName: `Both Dental ${run}`, domain: `both-${run}.test`, country: 'United States', tenantId: tenant.id, metadata: { location: 'Austin, TX' } });
  const server = http.createServer((req, res) => {
    const companies = req.url.includes('offset=0') ? [{ id: 'sb_both', external_id: 'osm:node/9', source: 'osm', name: `Both Dental ${run}`, domain: `both-${run}.test`,
      location: 'Somewhere Else', signals: [{ code: 'NO_ONLINE_BOOKING' }],
      contacts: [{ first_name: 'Play', last_name: 'Video', email: `play@both-${run}.test`, email_status: 'risky', status: 'lost', outbox: { by_status: {} } }] }] : [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, companies }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = { SELLBIRD_URL: `http://127.0.0.1:${server.address().port}`, SELLBIRD_TOKEN: 'tok' };
  try {
    const result = await syncFromSellbird({ tenantId: tenant.id, env });
    assert.equal(result.foundByBoth, 1);
    assert.equal(result.created, 0);
    const row = await knex('accounts').where('id', account.id).first();
    assert.deepEqual(row.metadata.found_by, ['leados', 'sellbird']);
    assert.equal(row.metadata.location, 'Austin, TX', "LeadOS's own fields win");
    assert.equal(row.metadata.discovered_by, undefined);
    assert.equal((await knex('contacts').where('account_id', account.id)).length, 0, 'a website button is never a contact');
    const listed = await listLinkedAccounts({ tenantId: tenant.id, limit: 500 });
    assert.deepEqual(listed.find((a) => a.id === account.id).foundBy, ['leados', 'sellbird']);
  } finally {
    server.close();
  }
});
