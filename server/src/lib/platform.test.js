import { dbTest } from './integrationTestDb.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadProviders,
  getProvider,
  isProviderAllowed,
  updateProvider,
} from './providers/registry.js';
import {
  computePreflightEstimate,
  reserveRunBudget,
  recordUsage,
  getCostLedger,
} from './providers/costEstimator.js';
import {
  normalizeDomain,
  normalizeCompanyName,
  upsertAccount,
  recordEvidence,
  recordSignal,
  setAccountWarmth,
  getAccountDossier,
} from '../services/leadGraph.js';
import { scoreInternationalCandidate } from '../services/engineC.js';
import { computeMaterialHash, detectMaterialChange } from '../services/engineB.js';
import { normalizeIndiaEvent } from '../services/engineA.js';
import {
  generateOutreachCopy,
  isTargetSuppressed,
  addSuppression,
  createOutreachDraft,
  approveOutreach,
  sendOutreach,
} from '../services/outreachEngine.js';
import knex from '../db/knex.js';
import { setTransportFactory } from './mailer.js';

dbTest('Provider Registry: loaded providers follow default policy and enforce kill switches', async () => {
  const providers = await loadProviders(true);
  assert.ok(providers.direct_crawlee);
  assert.equal(providers.direct_crawlee.enabled, true);
  assert.equal(providers.brightdata_serp.enabled, false);

  // Direct Crawlee is allowed
  const directCheck = await isProviderAllowed('direct_crawlee');
  assert.equal(directCheck.allowed, true);

  // Bright Data is disabled by default -> immediately blocked!
  const serpCheck = await isProviderAllowed('brightdata_serp');
  assert.equal(serpCheck.allowed, false);
  assert.match(serpCheck.reason, /disabled by admin policy/);
});

dbTest('Cost Estimator: calculates Low / Expected / High range and respects hard budget cap', async () => {
  const estimate = await computePreflightEstimate({
    engine: 'engine_c_international',
    targetCandidates: 25,
    enableHunter: false,
    enablePaidSerp: false,
  });

  assert.ok(typeof estimate.range.low === 'number');
  assert.ok(typeof estimate.range.expected === 'number');
  assert.ok(typeof estimate.range.high === 'number');
  assert.ok(estimate.range.low <= estimate.range.expected);
  assert.ok(estimate.range.expected <= estimate.range.high);

  // Hard cap enforcement: reserving with low cap throws
  await assert.rejects(
    reserveRunBudget({
      tenantId: (await knex('tenants').first()).id, engine: 'engine_c_international',
      config: { targetCandidates: 25, enablePaidSerp: true },
      hardCap: 0.0001, // extremely low cap
    }),
    /exceeds hard budget cap/
  );
});

dbTest('Lead Graph: apex domain deduplication and warmth state machine', async () => {
  // Domain normalization
  assert.equal(normalizeDomain('https://www.smileartsdental.com/book-now'), 'smileartsdental.com');
  assert.equal(normalizeDomain('http://apexorthopdx.com/about'), 'apexorthopdx.com');
  assert.equal(normalizeCompanyName('Apex Orthodontics LLC'), 'apex orthodontics');

  // Upsert account
  const tenantId = (await knex('tenants').first()).id;
  const rand = Math.random().toString(36).slice(2);
  const testDomain = 'testclinic-' + rand + '.com';
  const testName = 'Test Smile Dental ' + rand;
  const { account, created } = await upsertAccount({
    tenantId, canonicalName: testName + ' Clinic LLC',
    domain: testDomain,
    country: 'United States',
    sector: 'Dental Care',
    whyCompany: 'Portland multi-location practice',
    whyNow: 'Booking widget broken on mobile',
    estimatedValue: 7500,
  });
  assert.equal(created, true);
  assert.equal(account.domain, testDomain);
  assert.equal(account.warmth_state, 'Cold');

  // Re-upserting same domain deduplicates
  const { account: existing, created: createdAgain } = await upsertAccount({
    tenantId, canonicalName: testName,
    domain: `https://www.${testDomain}/contact`,
  });
  assert.equal(createdAgain, false);
  assert.equal(existing.id, account.id);

  // Record signal with explicit intent -> transitions to Warm
  const ev = await recordEvidence({
    url: `https://${testDomain}/careers`,
    excerpt: 'Looking for a dev agency to rebuild patient booking portal.',
  });
  assert.ok(ev.hash);

  await recordSignal({
    accountId: account.id,
    type: 'explicit_request',
    confidence: 0.95,
    evidenceId: ev.id,
  });

  const dossier = await getAccountDossier(account.id, tenantId);
  assert.equal(dossier.warmth_state, 'Warm');
  assert.ok(dossier.signals.length >= 1);
});

test('Engine C: 100-Point Scoring Rubric evaluates US Pilot ICP and enforces 70 threshold', () => {
  const highFit = scoreInternationalCandidate({
    country: 'United States',
    sector: 'Dental & Specialized Clinic',
    hasOnlineBooking: false,
    observedPainPoints: ['No online booking', 'Mobile 4.5s load', 'Broken quote form'],
    intentText: 'Looking for an agency to revamp our booking funnel',
    hasExplicitRequest: true,
    disclosedBudget: 8000,
    contactAvailable: true,
    publishedDaysAgo: 1,
  });

  assert.ok(highFit.totalScore >= 70);
  assert.equal(highFit.isQualified, true);
  assert.equal(highFit.isWarm, true);

  const lowFit = scoreInternationalCandidate({
    country: 'Brazil',
    sector: 'Generic commodity retail',
    hasOnlineBooking: true,
    observedPainPoints: [],
    intentText: '',
    hasExplicitRequest: false,
    disclosedBudget: 500,
    contactAvailable: false,
    publishedDaysAgo: 20,
  });

  assert.ok(lowFit.totalScore < 50);
  assert.equal(lowFit.isQualified, false);
  assert.equal(lowFit.isWarm, false);
});

test('Engine B: material content hashing ignores minor HTML whitespace and detects material changes', () => {
  const hash1 = computeMaterialHash('<div>Hello World!</div>');
  const hash2 = computeMaterialHash('   <div>  Hello   World!  </div>\n');
  assert.equal(hash1, hash2);

  // Non-material change
  const diff1 = detectMaterialChange('Contact us at info@example.com', 'Contact us at info@example.com (Hours 9-5)');
  assert.equal(diff1.material, false);

  // Material change: expansion / opening soon
  const diff2 = detectMaterialChange('Contact us', 'Grand opening soon for our second downtown location!');
  assert.equal(diff2.material, true);
  assert.equal(diff2.type, 'opening_soon');

  // Material change: hiring vendor / rfp
  const diff3 = detectMaterialChange('Home page', 'We are looking for a developer agency for our patient portal RFP');
  assert.equal(diff3.material, true);
  assert.equal(diff3.type, 'explicit_request');
});

test('Engine A: event taxonomy guarantees incorporation is not labeled as opening', () => {
  const inc = normalizeIndiaEvent({
    companyName: 'Nouveau Bio Pharma Pvt Ltd',
    eventType: 'incorporated',
  });
  assert.equal(inc.eventType, 'incorporated');
  assert.equal(inc.isConfirmedOpening, false);
  assert.match(inc.eventLabel, /Incorporated/);

  const openSoon = normalizeIndiaEvent({
    companyName: 'City Central Diagnostics',
    eventType: 'opening_soon',
  });
  assert.equal(openSoon.eventType, 'opening_soon');
  assert.equal(openSoon.isConfirmedOpening, false);
});

dbTest('Outreach Engine: human approval gate and global suppression', async () => {
  const tenantId = (await knex('tenants').first()).id;
  const testDomain = 'suppresstest-' + Math.random().toString(36).slice(2) + '.com';
  const testEmail = `doctor@${testDomain}`;

  const { account } = await upsertAccount({
    tenantId, verifiedAt: new Date(), canonicalName: 'Suppression Test Practice',
    domain: testDomain,
    country: 'United States',
  });

  // Draft enters 'draft' state, not 'sent' or 'scheduled'
  const draft = await createOutreachDraft({
    accountId: account.id, tenantId,
    framework: 'booking_pain',
  });
  assert.equal(draft.approval_state, 'draft');

  // Sending unapproved message throws!
  await assert.rejects(
    sendOutreach(draft.id, { tenantId }),
    /Human approval is required/
  );

  // Approve message
  const user = await knex('users').first();
  const approved = await approveOutreach(draft.id, { tenantId, userId: user?.id || null });
  assert.equal(approved.approval_state, 'approved');

  // No contact email: nothing to send to, and nothing pretends it went.
  await assert.rejects(sendOutreach(draft.id, { tenantId }), /no contact email/);
  const unchanged = await knex('outreach').where('id', draft.id).first();
  assert.equal(unchanged.sent_at, null);

  // Global suppression
  await addSuppression({ target: testEmail, reason: 'opt_out' });
  const isSupp = await isTargetSuppressed(testEmail);
  assert.equal(isSupp, true);
});

const SMTP_ENV = {
  SMTP_ENABLED: 'true', SMTP_HOST: 'smtp.test', SMTP_PORT: '465', SMTP_USERNAME: 'sales@tanzcorp.test',
  SMTP_PASSWORD: 'x', SMTP_FROM_ADDRESS: 'sales@tanzcorp.test', OUTREACH_FROM_NAME: 'Rohan at Tanz Corp', OUTREACH_DAILY_CAP: '1000',
};

async function approvedDraft(tenantId, label, email) {
  const run = Math.random().toString(36).slice(2);
  const domain = `${label}-${run}.com`;
  const { account } = await upsertAccount({ tenantId, verifiedAt: new Date(), canonicalName: `${label} ${run}`, domain, country: 'United States' });
  const contactId = `ct_${label}_${run}`;
  await knex('contacts').insert({ id: contactId, account_id: account.id, name: 'Pat Doe', work_email: email(domain), created_at: knex.fn.now() });
  const draft = await createOutreachDraft({ accountId: account.id, tenantId, contactId });
  await approveOutreach(draft.id, { tenantId });
  return { account, draft, contactId, domain, to: email(domain) };
}

dbTest('Outreach Engine: an approved message really goes out over SMTP, once, with the postal address', async () => {
  const tenantId = (await knex('tenants').first()).id;
  const { account, draft, to } = await approvedDraft(tenantId, 'smtptest', (d) => `pat@${d}`);
  const env = { ...SMTP_ENV };
  await assert.rejects(sendOutreach(draft.id, { tenantId, env }), /OUTREACH_POSTAL_ADDRESS/);
  env.OUTREACH_POSTAL_ADDRESS = '1 Test Street, Pune 411001, India';

  const sent = [];
  const restore = setTransportFactory(() => ({ sendMail: async (mail) => { sent.push(mail); return { messageId: '<m1@tanzcorp.test>', rejected: [] }; } }));
  try {
    const result = await sendOutreach(draft.id, { tenantId, env });
    assert.equal(result.sent, true);
    assert.equal(result.messageId, '<m1@tanzcorp.test>');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, to);
    assert.match(sent[0].text, /1 Test Street, Pune 411001, India/);
    assert.match(sent[0].text, /unsubscribe/i);
    assert.equal(sent[0].headers['List-Unsubscribe'], '<mailto:sales@tanzcorp.test?subject=unsubscribe>');
    const row = await knex('outreach').where('id', draft.id).first();
    assert.equal(row.approval_state, 'sent');
    assert.equal(row.message_id, '<m1@tanzcorp.test>');
    assert.equal((await knex('accounts').where('id', account.id).first()).warmth_state, 'Engaged');
    assert.equal((await sendOutreach(draft.id, { tenantId, env })).alreadySent, true);
    assert.equal(sent.length, 1, 'a second click never sends twice');
  } finally {
    setTransportFactory(restore);
  }

  // A failed send goes back to approved with the reason, ready to retry.
  const failing = await approvedDraft(tenantId, 'smtpfail', (d) => `owner@${d}`);
  const restoreFail = setTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('auth'), { code: 'EAUTH' }); } }));
  try {
    await assert.rejects(sendOutreach(failing.draft.id, { tenantId, env }), (e) => e.status === 502);
    const row = await knex('outreach').where('id', failing.draft.id).first();
    assert.equal(row.approval_state, 'approved');
    assert.match(row.error, /refused the sign-in/);
    assert.equal(row.sent_at, null);
  } finally {
    setTransportFactory(restoreFail);
  }

  // Suppressed recipients are a hard stop.
  await addSuppression({ target: failing.to, reason: 'opt_out' });
  await assert.rejects(sendOutreach(failing.draft.id, { tenantId, env }), (e) => e.status === 409);
});

dbTest('Outreach Engine: with Reoon set, a bad address is refused and a verified one is checked once', async () => {
  const tenantId = (await knex('tenants').first()).id;
  const env = { ...SMTP_ENV, OUTREACH_POSTAL_ADDRESS: '1 Test Street', REOON_API_KEY: 'test-key' };
  const checks = [];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const email = new URL(url).searchParams.get('email');
    checks.push(email);
    return { ok: true, json: async () => ({ status: email.startsWith('gone@') ? 'invalid' : 'safe' }) };
  };
  const sent = [];
  const restore = setTransportFactory(() => ({ sendMail: async (mail) => { sent.push(mail); return { messageId: '<v@x>', rejected: [] }; } }));
  try {
    const bad = await approvedDraft(tenantId, 'verifybad', (d) => `gone@${d}`);
    await assert.rejects(sendOutreach(bad.draft.id, { tenantId, env }), (e) => e.status === 400 && /would bounce/.test(e.message));
    assert.equal((await knex('contacts').where('id', bad.contactId).first()).verification_status, 'invalid');
    assert.equal((await knex('outreach').where('id', bad.draft.id).first()).approval_state, 'approved', 'refused before it was claimed');

    const good = await approvedDraft(tenantId, 'verifygood', (d) => `owner@${d}`);
    assert.equal((await sendOutreach(good.draft.id, { tenantId, env })).sent, true);
    assert.equal((await knex('contacts').where('id', good.contactId).first()).verification_status, 'verified');
    const again = await createOutreachDraft({ accountId: good.account.id, tenantId, contactId: good.contactId, framework: 'follow_up_1' });
    await approveOutreach(again.id, { tenantId });
    await sendOutreach(again.id, { tenantId, env });
    assert.deepEqual(checks, [bad.to, good.to], 'a verified address is not checked again');
    assert.equal(sent.length, 2);
  } finally {
    globalThis.fetch = savedFetch;
    setTransportFactory(restore);
  }
});

dbTest('Outreach Engine: the daily cap counts what already went out today', async () => {
  const tenantId = (await knex('tenants').first()).id;
  const sentToday = Number((await knex('outreach').where({ tenant_id: tenantId, approval_state: 'sent' }).andWhere('sent_at', '>=', new Date(new Date().setHours(0, 0, 0, 0))).count('* as n').first()).n);
  assert.ok(sentToday >= 1, 'the SMTP tests above sent today');
  const { draft } = await approvedDraft(tenantId, 'captest', (d) => `owner@${d}`);
  const env = { ...SMTP_ENV, OUTREACH_POSTAL_ADDRESS: '1 Test Street', OUTREACH_DAILY_CAP: '1' };
  await assert.rejects(sendOutreach(draft.id, { tenantId, env }), (e) => e.status === 429 && /sending limit \(1\)/.test(e.message));
  assert.equal((await knex('outreach').where('id', draft.id).first()).approval_state, 'approved', 'a capped message waits, still approved');
});

after(async () => {
  await knex.destroy().catch(() => {});
});
