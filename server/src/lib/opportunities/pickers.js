import { SERVICE_GROUPS } from './services.js';
import { readFileSync } from 'node:fs';
import { CATEGORIES } from '../categories.js';
import { canonicalCountry } from './config.js';

// Bundled data, never an external geocoder or model request while typing.
const catalogue = JSON.parse(
  readFileSync(new URL('../../catalogs/cities.json', import.meta.url), 'utf8'),
);
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const fold = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const countryName = (code) => countryNames.of(code);
const countryCodes = [...new Set(catalogue.cities.map((r) => r[3]))];
const commonTargets = [
  'US',
  'GB',
  'CA',
  'AU',
  'SG',
  'DE',
  'AE',
  'NZ',
  'IE',
  'NL',
  'IN',
];
export const COUNTRY_OPTIONS = [
  ...commonTargets,
  ...countryCodes
    .filter((code) => !commonTargets.includes(code))
    .sort((a, b) => countryName(a).localeCompare(countryName(b))),
].map((code) => ({
  value: countryName(code),
  label: countryName(code),
  detail: code,
  group: commonTargets.includes(code)
    ? 'Common targets'
    : 'Countries / territories',
}));
const choices = (values, group) =>
  values.map((value) => ({ value, label: value, group }));
export const SEARCH_OPTIONS = {
  countries: COUNTRY_OPTIONS,
  serviceGroups: SERVICE_GROUPS,
  services: SERVICE_GROUPS.flatMap((group) =>
    choices(group.services, group.label),
  ),
  companySizes: ['1-10', '11-50', '51-200', '201-500', '501-1000', '1001+'].map(
    (value) => ({ value, label: value + ' employees', group: 'Company size' }),
  ),
  signals: choices(
    [
      'Explicit project request',
      'Operational bottleneck',
      'Expansion',
      'New branch',
      'Opening soon',
      'Newly opened',
      'New service launch',
      'Product launch',
      'Funding',
      'Hiring',
      'New market entry',
      'Newly registered',
    ],
    'Signals to investigate',
  ),
  exclusions: choices(
    [
      'Employment vacancies',
      'Government equipment procurement',
      'Government procurement',
      'Freelancer promotion',
      'Agencies selling our services',
      'Franchises',
      'Enterprise companies',
      'Consumer-only businesses',
    ],
    'Exclusions',
  ),
};
const countryIndex = new Map(
  countryCodes.flatMap((code) => [
    [fold(code), code],
    [fold(countryName(code)), code],
  ]),
);
const labelFor = (...parts) => [...new Set(parts.filter(Boolean))].join(', ');
const cities = catalogue.cities.map(
  ([name, ascii, region, code, population, id]) => ({
    value: labelFor(name, region, countryName(code)),
    label: name,
    detail: labelFor(region, countryName(code)),
    countryCode: code,
    group: 'Cities',
    search: fold(labelFor(name, ascii, region, countryName(code))),
    name: fold(name),
    ascii: fold(ascii),
    population,
    id,
  }),
);
const regions = catalogue.regions.map(([id, name]) => {
  const code = id.split('.')[0];
  return {
    value: labelFor(name, countryName(code)),
    label: name,
    detail: countryName(code),
    countryCode: code,
    group: 'States / regions',
    search: fold(labelFor(name, countryName(code))),
    name: fold(name),
    population: 0,
    id,
  };
});

export const INDUSTRY_OPTIONS = [
  ...[
    'Professional services',
    'B2B SaaS',
    'Private healthcare',
    'Hospitality',
    'Property and interiors',
    'Education',
    'E-commerce',
    'Manufacturing',
    'Logistics',
    'Financial services',
    'Legal services',
    'Marketing agencies',
  ].map((label) => ({ value: label, label, group: 'Starting points' })),
  ...CATEGORIES.map(({ label, group }) => ({ value: label, label, group })),
];

export function locationSuggestions(
  query = '',
  countries = [],
  savedAreas = [],
) {
  const q = fold(String(query).slice(0, 150));
  const allowed = new Set(
    countries
      .map((c) => countryIndex.get(fold(canonicalCountry(c))))
      .filter(Boolean),
  );
  // An unrecognised custom country should not show suggestions from unrelated countries.
  if (countries.length && !allowed.size) return [];
  const matchesCountry = (item) =>
    !countries.length || allowed.has(item.countryCode);
  const saved = savedAreas
    .map((area) => {
      const code = countryIndex.get(
        fold(canonicalCountry(area.country_code || '')),
      );
      return {
        value: labelFor(area.label, code ? countryName(code) : ''),
        label: area.label,
        detail: code ? countryName(code) : 'Saved area',
        countryCode: code,
        group: 'Saved areas',
        search: fold(area.label),
        name: fold(area.label),
        population: 0,
      };
    })
    .filter(matchesCountry);
  const tokens = q.split(' ').filter(Boolean);
  const match = (item) => tokens.every((token) => item.search.includes(token));
  const rank = (item) =>
    !q
      ? 0
      : item.name === q || item.ascii === q
        ? 0
        : item.name.startsWith(q) || item.ascii?.startsWith(q)
          ? 1
          : 2;
  const candidates = [...cities, ...(q ? regions : [])]
    .filter((item) => matchesCountry(item) && match(item))
    .sort((a, b) => rank(a) - rank(b) || b.population - a.population);
  const seen = new Set();
  return [...saved.filter(match), ...candidates]
    .filter((item) => {
      const key = fold(item.value);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 12)
    .map(({ value, label, detail, group, countryCode }) => ({
      value,
      label,
      detail,
      group,
      countryCode,
    }));
}
