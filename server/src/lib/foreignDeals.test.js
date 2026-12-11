import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseUpworkXml,
  parseUpworkMeta,
  sanitizeHtml,
  detectServiceCategory,
} from './foreignDeals/sources.js';
import {
  evaluateDeterministicGate,
  computeContentHash,
  NEGATIVE_PATTERNS,
  MIN_DISCLOSED_BUDGET,
} from './foreignDeals/heuristics.js';
import {
  evaluateDeterministicScore,
  QUALIFICATION_THRESHOLD,
} from './foreignDeals/scoring.js';
import {
  generateDeterministicStrategy,
} from './foreignDeals/strategy.js';

test('Upwork XML parser extracts jobs, budgets, and country metadata without errors', () => {
  const xmlSample = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0">
    <channel>
      <title>Upwork Jobs</title>
      <item>
        <title><![CDATA[Next.js 15 &amp; FastAPI AI Portal Development]]></title>
        <link>https://www.upwork.com/jobs/~01abc123456</link>
        <description><![CDATA[
          Looking for senior fullstack agency to build an AI portal.<br />
          <b>Budget</b>: $8,500<br />
          <b>Posted On</b>: November 05, 2026 10:00:00 UTC<br />
          <b>Category</b>: Web Development<br />
          <b>Country</b>: United States<br />
        ]]></description>
        <pubDate>Thu, 05 Nov 2026 10:00:00 +0000</pubDate>
      </item>
      <item>
        <title>Hourly React Developer</title>
        <link>https://www.upwork.com/jobs/~01hourly789</link>
        <description><![CDATA[
          Need frontend developer.<br />
          <b>Hourly Range</b>: $45.00-$80.00<br />
          <b>Country</b>: United Kingdom<br />
        ]]></description>
        <pubDate>Thu, 05 Nov 2026 11:00:00 +0000</pubDate>
      </item>
    </channel>
  </rss>`;

  const items = parseUpworkXml(xmlSample);
  assert.equal(items.length, 2);

  const fixed = items[0];
  assert.equal(fixed.projectTitle, 'Next.js 15 & FastAPI AI Portal Development');
  assert.equal(fixed.sourceUrl, 'https://www.upwork.com/jobs/~01abc123456');
  assert.equal(fixed.isBudgetDisclosed, true);
  assert.equal(fixed.disclosedBudget, 8500);
  assert.equal(fixed.country, 'United States');
  assert.equal(fixed.serviceCategory, 'AI Agents & LLM Systems');

  const hourly = items[1];
  assert.equal(hourly.country, 'United Kingdom');
  assert.equal(hourly.estimatedBudgetMin, 3600); // 45 * 80
  assert.equal(hourly.estimatedBudgetMax, 12800); // 80 * 160
});

test('Deterministic heuristic gate drops stale listings (> 7 days)', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const freshDate = new Date('2026-11-04T12:00:00Z'); // 1 day old
  const staleDate = new Date('2026-10-25T12:00:00Z'); // 11 days old

  const freshRes = evaluateDeterministicGate({
    sourceUrl: 'https://upwork.com/jobs/fresh',
    projectTitle: 'SaaS Dashboard MVP',
    sanitizedDescription: 'Build modern dashboard in Next.js',
    sourcePublishedAt: freshDate,
    disclosedBudget: 5000,
  }, now);
  assert.equal(freshRes.pass, true);

  const staleRes = evaluateDeterministicGate({
    sourceUrl: 'https://upwork.com/jobs/stale',
    projectTitle: 'Old CRM Project',
    sanitizedDescription: 'Build modern dashboard',
    sourcePublishedAt: staleDate,
    disclosedBudget: 5000,
  }, now);
  assert.equal(staleRes.pass, false);
  assert.match(staleRes.reason, /Stale/);
});

test('Deterministic heuristic gate rejects negative non-outsourcing patterns (W2, Clearance, US Citizen only)', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const pubDate = new Date('2026-11-05T10:00:00Z');

  const w2Listing = {
    sourceUrl: 'https://upwork.com/jobs/w2',
    projectTitle: 'Senior Fullstack Engineer - W2 Only',
    sanitizedDescription: 'This position is W2 only for direct hire.',
    sourcePublishedAt: pubDate,
    disclosedBudget: 10000,
  };
  const w2Gate = evaluateDeterministicGate(w2Listing, now);
  assert.equal(w2Gate.pass, false);
  assert.match(w2Gate.reason, /Non-outsourcing/);

  const clearanceListing = {
    sourceUrl: 'https://upwork.com/jobs/clearance',
    projectTitle: 'DevOps Architect',
    sanitizedDescription: 'Candidate must have active security clearance required.',
    sourcePublishedAt: pubDate,
    disclosedBudget: 15000,
  };
  const clGate = evaluateDeterministicGate(clearanceListing, now);
  assert.equal(clGate.pass, false);
  assert.match(clGate.reason, /Non-outsourcing/);

  const usCitizenListing = {
    sourceUrl: 'https://upwork.com/jobs/uscit',
    projectTitle: 'Cloud Engineer',
    sanitizedDescription: 'US citizen only onsite requirement.',
    sourcePublishedAt: pubDate,
    disclosedBudget: 8000,
  };
  const usGate = evaluateDeterministicGate(usCitizenListing, now);
  assert.equal(usGate.pass, false);
  assert.match(usGate.reason, /Non-outsourcing/);
});

test('Deterministic heuristic gate rejects fixed budgets below $1,500', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const pubDate = new Date('2026-11-05T10:00:00Z');

  const lowBudget = {
    sourceUrl: 'https://upwork.com/jobs/low',
    projectTitle: 'Simple React Bugfix',
    sanitizedDescription: 'Fix small issue on frontend',
    sourcePublishedAt: pubDate,
    disclosedBudget: 350, // < $1,500
  };
  const lowGate = evaluateDeterministicGate(lowBudget, now);
  assert.equal(lowGate.pass, false);
  assert.match(lowGate.reason, /Under-budget/);

  const qualifiedBudget = {
    sourceUrl: 'https://upwork.com/jobs/high',
    projectTitle: 'Custom CRM System',
    sanitizedDescription: 'Build fullstack custom CRM portal',
    sourcePublishedAt: pubDate,
    disclosedBudget: 4500, // >= $1,500
  };
  const highGate = evaluateDeterministicGate(qualifiedBudget, now);
  assert.equal(highGate.pass, true);
});

test('SHA-256 deduplication produces stable 64-character hash', () => {
  const url = 'https://upwork.com/jobs/~01abc123';
  const title = 'Custom SaaS MVP';
  const hash1 = computeContentHash(url, title);
  const hash2 = computeContentHash(url, title);

  assert.equal(hash1.length, 64);
  assert.equal(hash1, hash2);

  const hashOther = computeContentHash('https://upwork.com/jobs/~01different', title);
  assert.notEqual(hash1, hashOther);
});

test('100-Point Scoring Rubric evaluates all 7 dimensions and enforces 70 threshold', () => {
  const now = new Date('2026-11-05T12:00:00Z');

  // Candidate A: High fit, large budget, enterprise buyer, immediate intent -> >= 70 QUALIFIED
  const highCandidate = {
    sourcePlatform: 'upwork',
    projectTitle: 'Healthcare SaaS MVP - Patient Portal & LLM Engine',
    sanitizedDescription: 'Looking for senior agency to build a Next.js 15 and FastAPI patient portal with HIPAA-compliant AI agent vector search. Budget $8,000-$12,000.',
    country: 'United States',
    disclosedBudget: 9000,
    sourcePublishedAt: new Date('2026-11-05T08:00:00Z'), // 4 hours ago
    rawRequirement: 'Enterprise verified payment client. Seeking agency immediately for production build.',
    contactUrl: 'https://upwork.com/jobs/patient-portal',
    serviceCategory: 'AI Agents & LLM Systems',
  };

  const evalHigh = evaluateDeterministicScore(highCandidate, now);
  assert.equal(evalHigh.total_score >= QUALIFICATION_THRESHOLD, true);
  assert.equal(evalHigh.rejection_reason, null);
  assert.equal(evalHigh.service_fit_score >= 18, true);
  assert.equal(evalHigh.freshness_score, 15);
  assert.equal(evalHigh.budget_score >= 13, true);

  // Candidate B: Legacy ERP / COBOL / low fit -> < 70 REJECTED with reason
  const lowFitCandidate = {
    sourcePlatform: 'upwork',
    projectTitle: 'Maintain Legacy SAP ERP and COBOL Mainframe Scripts',
    sanitizedDescription: 'Need developer to update old COBOL batch job for internal accounting.',
    country: 'Germany',
    disclosedBudget: 2200,
    sourcePublishedAt: new Date('2026-11-04T12:00:00Z'),
    serviceCategory: 'Custom Software Engineering',
  };

  const evalLow = evaluateDeterministicScore(lowFitCandidate, now);
  assert.equal(evalLow.total_score < QUALIFICATION_THRESHOLD, true);
  assert.notEqual(evalLow.rejection_reason, null);
  assert.match(evalLow.rejection_reason, /Fit|threshold/i);
});

test('Commercial Strategy Engine generates tech stack, positioning angle, price quote, and cold outreach', () => {
  const deal = {
    project_title: 'Automated Logistics Webhook & Internal Dashboard',
    sanitized_description: 'Need Next.js frontend with Redis and PostgreSQL event queue for courier webhooks.',
    service_category: 'Fullstack Web Application',
    country: 'United Kingdom',
    currency: 'GBP',
    disclosed_budget: 5000,
    estimated_budget_min: 4500,
    estimated_budget_max: 7500,
    client_name: 'David',
  };

  const strategy = generateDeterministicStrategy(deal);

  assert.ok(strategy.positioning_angle.length > 20);
  assert.ok(Array.isArray(strategy.recommended_tech_stack));
  assert.ok(strategy.recommended_tech_stack.includes('Next.js 15'));
  assert.ok(strategy.recommended_price_quote.includes('£') || strategy.recommended_price_quote.includes('$'));
  assert.ok(strategy.suggested_timeline.length > 5);
  assert.match(strategy.outreach_cold_email, /Tanz Corp/);
  assert.match(strategy.outreach_cold_email, /David/);
  assert.match(strategy.outreach_proposal_cover, /Tanz Corp/);
  assert.ok(Array.isArray(strategy.identified_objections));
  assert.ok(strategy.identified_objections.length >= 2);
});

