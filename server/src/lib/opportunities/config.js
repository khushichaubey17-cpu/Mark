import { CronExpressionParser } from 'cron-parser';
import { HttpError } from '../util.js';

export const DEPTHS = {
  quick: { passes: 1, pages: 1, maxCandidates: 100, research: false },
  balanced: { passes: 1, pages: 2, maxCandidates: 100, research: false },
  deep: { passes: 2, pages: 4, maxCandidates: 100, research: true },
};
export const INDIA_SOURCES = [
  {
    id: 'announcements',
    name: 'Company announcements and local news',
    available: true,
    description:
      'Dated public announcements found through enabled search providers.',
  },
  {
    id: 'official',
    name: 'Official public notices',
    available: true,
    description:
      'Search-indexed official Indian sources; direct CAPTCHA-only portals are not crawled.',
  },
  {
    id: 'procurement',
    name: 'CPPP / GeM public notices',
    available: true,
    description:
      'Indexed procurement notices only. Eligibility and deadlines require review.',
  },
  {
    id: 'mca',
    name: 'MCA company registrations',
    available: false,
    description:
      'No licensed dataset/API configured. Never inferred from opening announcements.',
  },
];
export const TEMPLATES = [
  {
    name: 'B2B services: website and conversion',
    countries: ['United States', 'United Kingdom', 'Canada'],
    industries: ['Professional services'],
    services: ['Website and conversion'],
    signals: ['Expansion', 'New service launch'],
    companySizes: ['11-50', '51-200'],
    exclusions: ['Government procurement', 'Employment vacancies'],
    minimumValue: 3000,
  },
  {
    name: 'SaaS: automation and AI workflows',
    countries: ['United States', 'Canada', 'Australia'],
    industries: ['B2B SaaS'],
    services: ['Workflow automation', 'AI integration'],
    signals: ['Product launch', 'Operational bottleneck'],
    companySizes: ['11-50', '51-200'],
    exclusions: ['Freelancer promotion', 'Employment vacancies'],
    minimumValue: 5000,
  },
  {
    name: 'Healthcare: booking and operations',
    countries: ['United Kingdom', 'Australia'],
    industries: ['Private healthcare'],
    services: ['Booking funnel', 'Operations automation'],
    signals: ['New branch', 'Expansion'],
    companySizes: ['11-50', '51-200'],
    exclusions: ['Public equipment procurement'],
    minimumValue: 3000,
  },
  ...[
    [
      'Accounting firms: document workflows',
      ['United Kingdom', 'Canada'],
      ['Accounting firms'],
      ['Workflow automation', 'CRM setup and integration'],
      ['Operational bottleneck', 'Explicit project request'],
    ],
    [
      'Legal firms: intake and follow-up',
      ['United States', 'United Kingdom'],
      ['Legal services'],
      ['Workflow automation', 'Website and conversion'],
      ['Explicit project request', 'Expansion'],
    ],
    [
      'Property managers: tenant operations',
      ['United Kingdom', 'Australia'],
      ['Property management'],
      ['Custom software development', 'Workflow automation'],
      ['Operational bottleneck', 'Expansion'],
    ],
    [
      'Manufacturers: quote and order workflows',
      ['United States', 'Germany'],
      ['Manufacturing'],
      ['Workflow automation', 'CRM setup and integration'],
      ['Explicit project request', 'New market entry'],
    ],
    [
      'E-commerce: conversion and integrations',
      ['United States', 'Australia'],
      ['E-commerce'],
      ['E-commerce development', 'Analytics and tracking'],
      ['Operational bottleneck', 'Product launch'],
    ],
    [
      'Logistics: customer portals',
      ['Canada', 'United Kingdom'],
      ['Logistics'],
      ['Custom software development', 'Workflow automation'],
      ['Explicit project request', 'Expansion'],
    ],
    [
      'Hospitality: direct-booking needs',
      ['United Kingdom', 'Australia'],
      ['Independent hotels'],
      ['Booking funnel', 'Website and conversion'],
      ['Explicit project request', 'Opening soon'],
    ],
    [
      'B2B SaaS: launch and onboarding',
      ['United States', 'Canada'],
      ['B2B SaaS'],
      ['Website and conversion', 'AI integration'],
      ['Product launch', 'Explicit project request'],
    ],
    [
      'India: new local openings',
      ['India'],
      [],
      ['Website and conversion', 'Booking funnel'],
      ['Opening soon', 'New branch'],
    ],
    [
      'India: manufacturing operations',
      ['India'],
      ['Manufacturing'],
      ['Workflow automation', 'Custom software development'],
      ['Operational bottleneck', 'Explicit project request'],
    ],
    [
      'India: education intake',
      ['India'],
      ['Education'],
      ['CRM setup and integration', 'Workflow automation'],
      ['New branch', 'Explicit project request'],
    ],
  ].map(([name, countries, industries, services, signals]) => ({
    name,
    countries,
    industries,
    services,
    signals,
    workspace:
      countries.length === 1 && countries[0] === 'India' ? 'india' : 'foreign',
    locations: [],
    companySizes: [],
    minimumValue: 0,
    exclusions: ['Employment vacancies', 'Government equipment procurement'],
    context:
      'Require evidence of a material problem relevant to the service. Existing capabilities and intentional pre-opening forms do not establish a gap.',
  })),
];
export function normalizeSourceUrl(value) {
  if (value && typeof value === 'object')
    return normalizeSourceUrl(
      value.ENG ||
        value.eng ||
        Object.values(value).find(
          (v) => typeof v === 'string' && /^https?:/i.test(v),
        ),
    );
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.startsWith('{')) {
    try {
      return normalizeSourceUrl(JSON.parse(text));
    } catch {
      return null;
    }
  }
  try {
    const u = new URL(text);
    return ['http:', 'https:'].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
const list = (value, fallback = [], limit = 12) =>
  [
    ...new Set(
      (Array.isArray(value) ? value : fallback)
        .map((x) => String(x).trim().slice(0, 150))
        .filter(Boolean),
    ),
  ].slice(0, limit);
export function canonicalCountry(value) {
  const text = String(value || '').trim();
  return (
    {
      us: 'United States',
      usa: 'United States',
      uk: 'United Kingdom',
      gb: 'United Kingdom',
      canada: 'Canada',
      ca: 'Canada',
      au: 'Australia',
      australia: 'Australia',
      india: 'India',
      in: 'India',
    }[text.toLowerCase()] || text
  );
}
function invalid(message) {
  throw new HttpError(400, message);
}
export function normalizeSearch(input = {}) {
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input);
    } catch {
      invalid('Invalid saved search configuration.');
    }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input))
    invalid('Search configuration must be an object.');
  const workspace =
    input.workspace === 'india'
      ? 'india'
      : input.workspace === 'accounts'
        ? 'accounts'
        : 'foreign';
  const depth = Object.hasOwn(DEPTHS, input.depth) ? input.depth : 'balanced';
  const hardCap = input.hardCap === null ? null : Number(input.hardCap ?? 5),
    targetCandidates = Number(input.targetCandidates ?? 10);
  if (
    hardCap !== null &&
    (!Number.isFinite(hardCap) || hardCap <= 0 || hardCap > 1000)
  )
    invalid('Run allowance must be greater than 0 and at most 1000 USD.');
  if (
    !Number.isInteger(targetCandidates) ||
    targetCandidates < 1 ||
    targetCandidates > DEPTHS[depth].maxCandidates
  )
    invalid(
      `Choose 1 to ${DEPTHS[depth].maxCandidates} accounts for this search depth.`,
    );
  const providers = {
    luna: input.providers?.luna !== false,
    gemini: input.providers?.gemini !== false,
    brightdata: input.providers?.brightdata === true,
    hunter: input.providers?.hunter === true,
    unlocker: input.providers?.unlocker === true,
    crawl4ai: input.providers?.crawl4ai === true,
    javascript: input.providers?.javascript === true,
  };
  if (
    workspace !== 'accounts' &&
    !providers.luna &&
    !providers.gemini &&
    !providers.brightdata
  )
    invalid('Enable at least one discovery provider.');
  const selectedSources = list(input.indiaSources, [
    'announcements',
    'official',
  ]);
  const indiaSources = selectedSources.length
    ? selectedSources
    : INDIA_SOURCES.filter((s) => s.available).map((s) => s.id);
  if (
    workspace === 'india' &&
    (!indiaSources.length ||
      indiaSources.some(
        (x) => !INDIA_SOURCES.find((s) => s.id === x && s.available),
      ))
  )
    invalid(
      'Choose an available Indian source. MCA dataset access is not configured.',
    );
  const countries =
    workspace === 'india'
      ? ['India']
      : list(input.countries, ['United States']).map(canonicalCountry);
  const services = list(input.services, ['Website and conversion'], 128);
  const minimumValue = Number(input.minimumValue ?? 0),
    freshnessDays = Number(input.freshnessDays ?? 30);
  if (!Number.isFinite(minimumValue) || minimumValue < 0 || minimumValue > 1e8)
    invalid('Invalid minimum desired project value.');
  if (
    !Number.isInteger(freshnessDays) ||
    freshnessDays < 1 ||
    freshnessDays > 365
  )
    invalid('Freshness window must be 1 to 365 days.');
  const accountIds = list(input.accountIds);
  if (workspace === 'accounts' && !accountIds.length)
    invalid('Select at least one account to monitor.');
  return {
    workspace,
    name: String(
      input.name ||
        (workspace === 'india'
          ? 'India opening radar'
          : 'International prospect search'),
    )
      .trim()
      .slice(0, 150),
    depth,
    hardCap,
    targetCandidates,
    countries,
    services,
    minimumValue,
    currency: /^[A-Z]{3}$/.test(input.currency || '') ? input.currency : 'USD',
    industries: list(input.industries, ['Professional services']),
    companySizes: list(input.companySizes, ['11-50', '51-200']),
    signals: list(input.signals, ['Expansion', 'Explicit project request']),
    exclusions: list(input.exclusions, [
      'Employment vacancies',
      'Government equipment procurement',
    ]),
    locations: list(input.locations),
    indiaSources,
    freshnessDays,
    providers,
    accountIds,
    allowProcurement: input.allowProcurement === true,
    excludeKnown: input.excludeKnown !== false,
    refresh: input.refresh === true,
    refreshEvidence: input.refreshEvidence === true,
    actions: {
      notify: input.actions?.notify !== false,
      review: input.actions?.review !== false,
      draft: input.actions?.draft === true,
    },
    context: String(input.context || '').slice(0, 1500),
  };
}
export function nextRuns(cron, timezone, count = 3, currentDate = new Date()) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone }).format(currentDate);
    if (typeof cron !== 'string' || cron.trim().split(/\s+/).length !== 5)
      invalid('Use a five-field cron expression.');
    const expression = CronExpressionParser.parse(cron, {
      tz: timezone,
      currentDate,
    });
    return Array.from({ length: count }, () => expression.next().toDate());
  } catch {
    invalid(
      'Enter a valid five-field cron and IANA timezone, such as Asia/Kolkata.',
    );
  }
}
export function discoveryPasses(c) {
  return Math.max(DEPTHS[c.depth].passes, Math.ceil(c.targetCandidates / 25));
}
export function searchEstimate(config) {
  const c = normalizeSearch(config),
    spec = DEPTHS[c.depth];
  const inference = Number(process.env.LEGION_MODEL_RESERVE_USD || 0.25);
  if (!Number.isFinite(inference) || inference <= 0)
    invalid('Configure a finite, positive model reservation.');
  const discoveryRequests =
    c.workspace === 'accounts'
      ? 0
      : (Number(c.providers.luna) + Number(c.providers.gemini)) *
        discoveryPasses(c);
  const modelRequests =
    discoveryRequests +
    Math.ceil(c.targetCandidates / 10) +
    (spec.research ? c.targetCandidates : 0) +
    (c.providers.luna ? 1 : 0);
  const searchCost = c.providers.brightdata
    ? discoveryPasses(c) *
      2 *
      Number(process.env.BRIGHTDATA_SERP_USD_PER_REQUEST || 0.0015)
    : 0;
  const contactReserve = c.providers.hunter
    ? c.targetCandidates * Number(process.env.HUNTER_LOOKUP_RESERVE_USD || 0.1)
    : 0;
  const fallbackReserve = c.providers.unlocker
    ? c.targetCandidates *
      spec.pages *
      Number(process.env.BRIGHTDATA_UNLOCKER_USD_PER_REQUEST || 0.0015)
    : 0;
  const reserve =
    modelRequests * inference + searchCost + contactReserve + fallbackReserve;
  if (!Number.isFinite(reserve) || reserve < 0)
    invalid('Invalid provider reservation rate setting.');
  return {
    currency: 'USD',
    kind: 'reservation',
    expected: reserve,
    maximumNewSpend: c.hardCap,
    usdInr: Number(process.env.USD_INR_ESTIMATE || 90),
    modelRequests,
    discoveryRequests,
    pagesPerAccount: spec.pages,
    note: 'Allowance before new work. Unknown charges retain reservations; retries can stop at the cap. Actual invoice may differ. No lead-volume forecast.',
  };
}
