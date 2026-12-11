/**
 * The three numbers on a lead, and the colour each one wears.
 *
 * Opportunity (is it worth selling to), Confidence (do we actually know that)
 * and Deal readiness (can it close this week) are separate questions with
 * separate bands. They share one three-step scale - strong, middling, weak -
 * so a row of them reads at a glance, but they are never added or averaged.
 */

/** Opportunity tier A/B/C. */
export const tierTone = (tier) => ({ A: 'hot', B: 'warm', C: 'cold' })[String(tier || 'C').toUpperCase()] || 'cold';

/** Confidence level high/medium/low. */
export const confidenceTone = (level) => (level === 'high' ? 'hot' : level === 'medium' ? 'warm' : 'cold');

/** Deal readiness band, from the server's verdict or the bare score. */
export const dealBand = (deal, score) => deal?.band || (score >= 70 ? 'hot' : score >= 50 ? 'warm' : 'cold');

/** What a category is worth: T1 high ticket, T2 mid, T3 low. */
export const valueTierTone = (t) => (t === 'T1' ? 'hot' : t === 'T2' ? 'warm' : 'cold');

export const TIER_MEANING = { A: 'Call this week', B: 'Worth a call', C: 'Only in volume' };

export const VALUE_TIER_MEANING = {
  T1: 'High ticket - a single close pays for the month',
  T2: 'Mid ticket - retainer territory',
  T3: 'Low ticket - only worth it in volume',
};

export const VALUE_TIER_LABEL = { T1: 'High ticket', T2: 'Mid ticket', T3: 'Low ticket' };

/** Why a deal is, or is not, ready: the reasons, then what holds it back. */
export function dealWhy(deal) {
  if (!deal) return '';
  return [...(deal.reasons || []), ...(deal.blockers || []).map((b) => 'Held back: ' + b)].join('\n');
}

/** Below this a lead cannot be assigned to a rep. The server enforces it; the UI explains it. */
export const ASSIGN_FLOOR = 60;
