import React from 'react';
import { Flame } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { ASSIGN_FLOOR, confidenceTone, dealBand, dealWhy, tierTone, valueTierTone, VALUE_TIER_MEANING } from '../../lib/bands.js';
import { priceBand } from '../../lib/format.js';
import { Badge } from '../../ui/Badge.jsx';
import { ScoreChip } from '../../ui/Figures.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';

/**
 * The three numbers on a lead, as chips. Each answers a different question and
 * they are shown side by side, never combined:
 *
 *   Opp  - is this worth selling to
 *   Conf - do we actually know that
 *   Deal - can a big deal close here this week
 */

export function OppChip({ lead, label = 'Opp', className }) {
  return (
    <Tooltip content={'Opportunity score: is this worth selling to' + (lead.tier ? '\nTier ' + lead.tier : '')}>
      <ScoreChip label={label} value={lead.score} tone={tierTone(lead.tier)} className={className} />
    </Tooltip>
  );
}

export function ConfChip({ lead, label = 'Conf', className }) {
  if (lead.confidence == null) return null;
  const below = Number(lead.confidence) < ASSIGN_FLOOR;
  return (
    <Tooltip
      content={
        'Data confidence: how much of this record is actually evidenced' +
        (below ? '\nUnder ' + ASSIGN_FLOOR + '% - it cannot be assigned to a rep yet' : '')
      }
    >
      <ScoreChip label={label} value={lead.confidence} suffix="%" tone={confidenceTone(lead.confidenceLevel)} className={className} />
    </Tooltip>
  );
}

/** "Can a big deal close here this week" - hover for why, and what holds it back. */
export function DealChip({ lead, deal = lead?.deal, score = lead?.deal_score, label = 'Deal', className }) {
  if (!deal && !score) return label ? null : <span className="text-faint">-</span>;
  const band = dealBand(deal, score);
  return (
    <Tooltip content={'Deal readiness: ' + band + '\n' + (dealWhy(deal) || 'Size, visible pain, and a reachable owner')}>
      <ScoreChip label={label} value={deal?.score ?? score} tone={band} icon={band === 'hot' ? Flame : undefined} className={className} />
    </Tooltip>
  );
}

/** All three, in a fixed order, for cards and rows. */
export function ScoreTriplet({ lead, className }) {
  return (
    <span className={cx('flex flex-wrap items-center gap-1', className)}>
      <OppChip lead={lead} />
      <ConfChip lead={lead} />
      <DealChip lead={lead} />
    </span>
  );
}

/** What the category is worth to an agency: T1, T2 or T3. */
export function ValueTier({ tier }) {
  if (!tier) return null;
  return (
    <Tooltip content={VALUE_TIER_MEANING[tier] || 'What this category is typically worth to an agency'}>
      <Badge tone={valueTierTone(tier)}>{tier}</Badge>
    </Tooltip>
  );
}

/** What is already on file for a lead - the facts that decide where a rep should start. */
export function KnownBadges({ lead }) {
  const none = !lead.phone && !lead.website && lead.review_count == null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {lead.phone_type === 'mobile' ? (
        <Tooltip content="Takes WhatsApp">
          <Badge tone="good">mobile</Badge>
        </Tooltip>
      ) : null}
      {lead.phone_normalized && lead.phone_type !== 'mobile' ? <Badge tone="good">phone</Badge> : null}
      {lead.phone && !lead.phone_normalized ? (
        <Tooltip content="Cannot be dialled as stored">
          <Badge tone="bad">bad phone</Badge>
        </Tooltip>
      ) : null}
      {lead.website ? <Badge tone="info">site</Badge> : null}
      {lead.review_count != null ? <Badge tone="good" className="tabular">{Number(lead.review_count).toLocaleString()} rev</Badge> : null}
      {none ? <span className="text-faint">-</span> : null}
    </span>
  );
}

/** The package to pitch and what it costs. */
export function PackageLine({ pkg, monthly = '/mo', className }) {
  if (!pkg) return null;
  return (
    <span className={cx('text-xs text-muted', className)}>
      {pkg.name} · <span className="tabular">{priceBand(pkg, monthly)}</span>
    </span>
  );
}
