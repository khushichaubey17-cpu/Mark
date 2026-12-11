import { HttpError } from '../lib/util.js';

/**
 * Standardized Indian Business Event Taxonomy (Section 3 Spec):
 * - incorporated: MCA registration date ONLY. Explicitly NOT a shop opening.
 * - opening_soon: Dated launch/opening announcement.
 * - newly_opened: Independent dated opening verification.
 * - expanding: New city branch, facility, franchise, or major hiring.
 * - procurement_intent: Government/Public tender or RFP (CPPP / GeM).
 * - website_change: Independently observed website / digital service change.
 */
export const INDIA_EVENT_TYPES = [
  'incorporated',
  'opening_soon',
  'newly_opened',
  'expanding',
  'procurement_intent',
  'website_change',
];

/**
 * Normalizes an India event candidate with strict distinction between incorporation and physical opening.
 */
export function normalizeIndiaEvent(rawCandidate) {
  const eventType = INDIA_EVENT_TYPES.includes(rawCandidate.eventType)
    ? rawCandidate.eventType
    : null;

  // Strict check: an incorporation is NEVER labeled as an opening without independent evidence
  const isOpening = eventType === 'newly_opened' && !!rawCandidate.sourceUrl && !!rawCandidate.evidenceExcerpt && Number.isFinite(Date.parse(rawCandidate.occurredAt)) && Date.parse(rawCandidate.occurredAt) <= Date.now();
  const label = eventType === 'incorporated'
    ? 'Newly Incorporated Company (Entity Registered)'
    : eventType === 'opening_soon'
    ? 'Imminent Business Launch / Opening Soon'
    : eventType === 'newly_opened'
    ? 'Recently Opened Commercial Establishment'
    : eventType === 'expanding'
    ? 'Branch Expansion / New Market Entry'
    : eventType === 'procurement_intent'
    ? 'Active Procurement Tender / RFP'
    : eventType === 'website_change' ? 'Website & Digital Stack Change' : 'Unclassified event';

  return {
    ...rawCandidate,
    eventType,
    isConfirmedOpening: isOpening,
    eventLabel: label,
    country: 'India',
  };
}

/**
 * Runs Engine A India New-Business Discovery sweep.
 */
export async function runEngineADiscovery() {
  throw new HttpError(501, 'India Launch Radar has no live source adapter yet. No accounts or evidence were created.');
}
