import { Ban, CircleHelp, ClipboardCheck, DatabaseZap, Flame, Radar, Smartphone } from 'lucide-react';

/**
 * The review queues, matching the things that actually have to happen to a lead
 * between a sweep and a phone call. They were one screen once and it was a mess:
 * "confirm this exists" and "is this worth a rep's day" are different jobs done
 * by different people.
 *
 * Shared by the review page, the sidebar and the command palette, so a queue
 * is the same list wherever it is opened from.
 */
export const QUEUES = {
  hot: {
    label: 'Close this week',
    icon: Flame,
    blurb:
      'The deals worth chasing now: a business big enough to pay, a problem they can see today, and a number that ' +
      'reaches the owner. Chains, government bodies and duplicates are already out. Ranked by deal readiness - ' +
      'start at the top, and lead with the line under each name.',
    params: { discoveryStatus: 'qualified,verified', status: 'pending_review', hasPhone: 'true', minDeal: '50', sort: 'deal' },
    verifiable: true,
    approvable: true,
  },
  apps: {
    label: 'App pitch',
    icon: Smartphone,
    blurb:
      'Schools, coaching classes, preschools and news houses with no app of their own - their site, Google Play and the ' +
      'App Store were all checked, and a same-name app elsewhere keeps a lead out until someone looks. Institutes get the ' +
      'institute app; news channels, papers and portals get our news app and newsroom admin. Narrow by category below.',
    params: { appPitch: 'true', status: 'pending_review', discoveryStatus: 'discovered,verifying,verified,qualified', sort: 'deal' },
    approvable: true,
  },
  enrich: {
    label: 'Needs data',
    icon: DatabaseZap,
    blurb:
      'Real businesses from a directory, but missing the numbers that decide whether they are worth calling. ' +
      'The review count is the big one - it is the entire demand score, and without it every lead here scores the same.',
    params: { discoveryStatus: 'verified', sort: 'priority' },
    verifiable: true,
  },
  confirm: {
    label: 'Unconfirmed',
    icon: CircleHelp,
    blurb:
      'Recalled by the model from memory, not read from a directory - some will not exist. ' +
      'Research and verify checks each against live web search: leads that come back with citations are promoted, ' +
      'ones that do not stay here.',
    params: { discoveryStatus: 'discovered,verifying', includeDisqualified: 'true', sort: 'priority' },
    verifiable: true,
  },
  review: {
    label: 'Review queue',
    icon: ClipboardCheck,
    blurb:
      'Verified, qualified, and waiting on your decision. Approving is the only thing that puts a lead ' +
      'onto a board. Verification alone never does, and assigning does not approve.',
    params: { discoveryStatus: 'qualified', status: 'pending_review', sort: 'deal' },
    approvable: true,
  },
  platform: {
    label: 'Evidence & Warm Signals',
    short: 'Warm signals',
    icon: Radar,
    blurb:
      'Evidence-backed accounts from Engine C (International ICP) and Engine A (India Radar). Each card details observed ' +
      'pain, proposed offer, and one-click human Approve / Watch / Reject gates. There is no bulk approval here.',
    params: { sort: 'deal' },
    isPlatform: true,
  },
  rejected: {
    label: 'Rejected',
    icon: Ban,
    blurb: 'Disqualified, or confirmed not to exist.',
    params: { discoveryStatus: 'rejected', includeDisqualified: 'true' },
  },
};

export const QUEUE_KEYS = Object.keys(QUEUES);

/** The app check's verdicts, as the App pitch queue's sub-filters. */
export const APP_FILTERS = [
  ['no_app', 'No app'],
  ['unclear', 'Possible app - check'],
  ['unchecked', 'Not checked'],
  ['has_app,white_label', 'Has an app'],
];

export const APP_FILTER_VALUES = APP_FILTERS.map(([value]) => value);

/** A queue's params, with the app filter applied in the App pitch queue. */
export function queueParams(key, appFilter = 'no_app') {
  const p = QUEUES[key].params;
  return key === 'apps' ? { ...p, appStatus: appFilter } : p;
}

/** Where a queue lives. "Close this week" is the default, so it carries no param. */
export const queueHref = (key) => (key === 'hot' ? '/review' : '/review?queue=' + key);
