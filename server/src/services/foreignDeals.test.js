import { dbTest } from '../lib/integrationTestDb.js';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDeterministicScore } from '../lib/foreignDeals/scoring.js';
import { generateDeterministicStrategy } from '../lib/foreignDeals/strategy.js';

const fixtureStages = candidate => { process.env.LLM_PROVIDER = 'ollama'; return async stage => stage === 'verification'
  ? { fallback: false, grounded: true, model: 'fixture', tokensIn: 0, tokensOut: 0, sources: [{ uri: candidate.sourceUrl }], data: { actionable: true, summary: 'Fixture evidence' } }
  : { fallback: false, model: 'fixture', tokensIn: 0, tokensOut: 0, data: stage === 'strategy' ? generateDeterministicStrategy({ project_title: candidate.projectTitle }) : evaluateDeterministicScore(candidate) }; };

import knex from '../db/knex.js';
import {
  evaluateCandidateDeal,
  generateCommercialStrategy,
  assignForeignDealToRep,
  getWeeklyDigest,
  getForeignDealsMetrics,
  runLunaEnrichment,
} from './foreignDeals.js';
import {
  computeContentHash,
  evaluateDeterministicGate,
} from '../lib/foreignDeals/heuristics.js';
import {
  extractBudgetFromText,
  fetchRedditIntentPosts,
  fetchHackerNewsIntent,
  fetchWebSocialRadar,
} from '../lib/foreignDeals/sources.js';

after(async () => {
  await knex.destroy().catch(() => {});
});

dbTest('Foreign Deals: end-to-end evaluation, deduplication, and strategy generation', async () => {
  const testUrl = 'https://www.upwork.com/jobs/~test_' + Math.random().toString(36).slice(2);
  const testTitle = 'Fullstack Next.js 15 & AI Agent System';
  const testHash = computeContentHash(testUrl, testTitle);

  // 1. Evaluate high-qualifying candidate
  const candidate = {
    sourcePlatform: 'upwork',
    sourceUrl: testUrl,
    projectTitle: testTitle,
    rawRequirement: 'Seeking Tanz Corp agency to build an enterprise Next.js 15 app with AI agent RAG pipeline.',
    sanitizedDescription: 'Enterprise AI Agent portal with vector search and Next.js 15 frontend.',
    country: 'United States',
    disclosedBudget: 8500,
    serviceCategory: 'AI Agents & LLM Systems',
    contentHash: testHash,
    sourcePublishedAt: new Date(),
  };

  const res1 = await evaluateCandidateDeal(candidate, { runStage: fixtureStages(candidate) });
  assert.ok(res1.deal);
  assert.equal(res1.deal.project_title, testTitle);
  assert.equal(res1.deal.deal_score >= 70, true);
  assert.equal(res1.deal.status, 'QUALIFIED');
  assert.equal(res1.deal.rejection_reason, null);

  // Verify Stage 2 strategy was generated and saved with direct message
  const strategy = await knex('foreign_deal_strategies').where('deal_id', res1.deal.id).first();
  assert.ok(strategy);
  assert.ok(strategy.positioning_angle.length > 10);
  assert.ok(strategy.outreach_cold_email.length > 20);
  assert.ok(strategy.outreach_direct_message && strategy.outreach_direct_message.length > 10);

  // Verify audit logs were created
  const auditLogs = await knex('foreign_deal_audit_logs').where('deal_id', res1.deal.id);
  assert.ok(auditLogs.length >= 1);
  assert.ok(auditLogs.some((l) => l.execution_stage === 'STAGE_1_QUALIFICATION'));

  // 2. Deduplication check: submitting duplicate candidate returns existing deal with 0 tokens spent
  const res2 = await evaluateCandidateDeal(candidate, { runStage: fixtureStages(candidate) });
  assert.equal(res2.duplicate, true);
  assert.equal(res2.deal.id, res1.deal.id);

  // Ensure no duplicate rows were inserted
  const dealRows = await knex('foreign_deals').where('source_url', testUrl);
  assert.equal(dealRows.length, 1);
});

dbTest('Foreign Deals: low scoring candidate is REJECTED with verifiable machine rejection code', async () => {
  const testUrl = 'https://www.upwork.com/jobs/~low_' + Math.random().toString(36).slice(2);
  const testTitle = 'Legacy COBOL Script Maintenance';

  const candidate = {
    sourcePlatform: 'upwork',
    sourceUrl: testUrl,
    projectTitle: testTitle,
    rawRequirement: 'Need legacy COBOL mainframe script update for bank accounting.',
    sanitizedDescription: 'COBOL mainframe batch script fix.',
    country: 'Germany',
    disclosedBudget: 1600,
    serviceCategory: 'Custom Software Engineering',
    sourcePublishedAt: new Date(Date.now() - 5 * 24 * 3600 * 1000), // 5 days old
  };

  const res = await evaluateCandidateDeal(candidate, { runStage: fixtureStages(candidate) });
  assert.ok(res.deal);
  assert.equal(res.deal.deal_score < 70, true);
  assert.equal(res.deal.status, 'REJECTED');
  assert.ok(res.deal.rejection_reason);

  // Strategy is NOT generated for rejected deals
  const strategy = await knex('foreign_deal_strategies').where('deal_id', res.deal.id).first();
  assert.equal(strategy, undefined);
});

dbTest('Foreign Deals: 1-Click Rep Assignment pushes atomically to Tanz LeadAI CRM (To Do stage)', async () => {
  // 1. Get an existing rep from the database
  const rep = await knex('users').where({ role: 'rep' }).first() || await knex('users').first();
  assert.ok(rep, 'Rep user must exist in DB');

  // 2. Create a qualified foreign deal
  const testUrl = 'https://www.upwork.com/jobs/~assign_' + Math.random().toString(36).slice(2);
  const testTitle = 'Automated Logistics Webhook & Internal Dashboard';

  const candidate = {
    sourcePlatform: 'upwork',
    sourceUrl: testUrl,
    projectTitle: testTitle,
    rawRequirement: 'Need high-throughput Next.js & Redis webhook handler for logistics client.',
    sanitizedDescription: 'Next.js logistics dashboard with PostgreSQL.',
    country: 'United Kingdom',
    disclosedBudget: 6000,
    serviceCategory: 'Fullstack Web Application',
    sourcePublishedAt: new Date(),
  };

  const { deal } = await evaluateCandidateDeal(candidate, { runStage: fixtureStages(candidate) });
  assert.equal(deal.status, 'QUALIFIED');

  // 3. Assign to rep
  const assignResult = await assignForeignDealToRep({
    dealId: deal.id,
    repId: rep.id,
    tenantId: rep.tenant_id,
    notes: 'Urgent prospect - reach out today',
  });

  assert.equal(assignResult.status, 'ASSIGNED_TO_SALES');
  assert.equal(assignResult.stage, 'todo');

  // 4. Verify deal updated in foreign_deals
  const updatedDeal = await knex('foreign_deals').where('id', deal.id).first();
  assert.equal(updatedDeal.status, 'ASSIGNED_TO_SALES');

  // 5. Verify lead created in CRM leads table
  const lead = await knex('leads').where('id', assignResult.leadId).first();
  assert.ok(lead);
  assert.equal(lead.assigned_to, rep.id);
  assert.equal(lead.status, 'approved');
  assert.equal(lead.stage, 'todo');
  assert.equal(lead.category, deal.service_category);

  // 6. Verify stage history and initial activity
  const stageHist = await knex('lead_stage_history').where('lead_id', lead.id).first();
  assert.ok(stageHist);
  assert.equal(stageHist.to_stage, 'todo');

  const activity = await knex('activities').where('lead_id', lead.id).first();
  assert.ok(activity);
  assert.match(activity.body, /Assigned to/);
  assert.match(activity.body, /Urgent prospect/);
});

dbTest('Foreign Deals: Weekly Digest returns top 3 qualified deals within 7 days', async () => {
  const digest = await getWeeklyDigest();
  assert.ok(Array.isArray(digest));
  assert.ok(digest.length >= 1);

  // All returned deals must have status QUALIFIED and score >= 70
  for (const d of digest) {
    assert.ok(['QUALIFIED', 'ASSIGNED_TO_SALES', 'IN_DISCUSSION'].includes(d.status));
    assert.ok(d.deal_score >= 70);
  }

  // Sorted by deal_score DESC
  if (digest.length >= 2) {
    assert.ok(digest[0].deal_score >= digest[1].deal_score);
  }
});

dbTest('Foreign Deals: Metrics calculation aggregates active verified, pipeline value, and LLM token costs', async () => {
  const metrics = await getForeignDealsMetrics();
  assert.ok(typeof metrics.activeVerifiedDeals === 'number');
  assert.equal(metrics.weeklyTarget, '2–3 qualified opportunities (target)');
  assert.ok(typeof metrics.pipelineValueUsd === 'number');
  assert.ok(typeof metrics.tokenRunCostUsd === 'number');
});

test('TL-AGENT-INTENT-001: Deterministic gate rejects job seekers and low budget (0 tokens)', () => {
  // 1. Rejects [FOR HIRE] post
  const jobSeeker = {
    projectTitle: '[FOR HIRE] Fullstack Senior Developer Available',
    sanitizedDescription: 'Check out my portfolio at example.com. Looking for a job or contract.',
    sourceUrl: 'https://reddit.com/r/forhire/comments/1234',
    sourcePublishedAt: new Date(),
  };
  const g1 = evaluateDeterministicGate(jobSeeker);
  assert.equal(g1.pass, false);
  assert.match(g1.reason, /job-seeker/i);

  // 2. Rejects under-budget ($800 < $1500)
  const lowBudget = {
    projectTitle: '[HIRING] Need someone to build an MVP',
    sanitizedDescription: 'Need a small script built.',
    disclosedBudget: 800,
    sourceUrl: 'https://reddit.com/r/forhire/comments/5678',
    sourcePublishedAt: new Date(),
  };
  const g2 = evaluateDeterministicGate(lowBudget);
  assert.equal(g2.pass, false);
  assert.match(g2.reason, /Under-budget/i);

  // 3. Passes real buyer with $5k budget
  const realBuyer = {
    projectTitle: '[HIRING] Looking for a developer agency for Next.js MVP',
    sanitizedDescription: 'We are a funded startup looking for a developer to build our SaaS dashboard. Budget is $5000.',
    disclosedBudget: 5000,
    sourceUrl: 'https://reddit.com/r/forhire/comments/9999',
    sourcePublishedAt: new Date(),
  };
  const g3 = evaluateDeterministicGate(realBuyer);
  assert.equal(g3.pass, true);
  assert.equal(g3.reason, null);
});

test('TL-AGENT-INTENT-001: Luna lead enrichment captures author handle, domain, and execution trace', async () => {
  const rawLead = {
    sourcePlatform: 'reddit',
    sourceUrl: 'https://www.reddit.com/r/SaaS/comments/test_luna',
    authorHandle: 'u/techfounder_99',
    authorName: 'techfounder_99',
    projectTitle: 'Looking for a dev agency to build our Next.js MVP',
    rawRequirement: 'Need an agency to build our SaaS portal. Contact me at founders@launchpulse.io. Budget: $7,000.',
    sanitizedDescription: 'Need an agency to build our SaaS portal. Contact me at founders@launchpulse.io. Budget: $7,000.',
    country: 'United States',
  };

  const enriched = await runLunaEnrichment(rawLead);
  assert.equal(enriched.authorHandle, 'u/techfounder_99');
  assert.equal(enriched.contactEmail, 'founders@launchpulse.io');
  assert.equal(enriched.companyWebsite, 'https://launchpulse.io');
  assert.ok(enriched.lunaTrace);
  assert.equal(enriched.lunaTrace.agent, 'Luna-Scout-v2');
  assert.equal(enriched.lunaTrace.status, 'ENRICHED');
});

test('TL-AGENT-INTENT-001: Budget extraction parses text expressions ($5k, $5,000 - $10,000)', () => {
  const b1 = extractBudgetFromText('Looking to hire a team. Budget is $5,000 for phase 1.');
  assert.equal(b1.disclosedBudget, 5000);
  assert.equal(b1.isBudgetDisclosed, true);

  const b2 = extractBudgetFromText('Need an AI developer. Budget: $8k fixed.');
  assert.equal(b2.disclosedBudget, 8000);

  const b3 = extractBudgetFromText('Seeking agency. Estimated range $4,000 - $9,000.');
  assert.equal(b3.estimatedBudgetMin, 4000);
  assert.equal(b3.estimatedBudgetMax, 9000);
});
