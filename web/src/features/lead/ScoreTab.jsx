import React from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { ASSIGN_FLOOR, TIER_MEANING, confidenceTone, dealBand, tierTone } from '../../lib/bands.js';
import { dateTime } from '../../lib/format.js';
import { Badge } from '../../ui/Badge.jsx';
import { Meter } from '../../ui/Figures.jsx';
import { Callout, Card, EmptyState } from '../../ui/Surface.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';
import { BlockTitle, Point } from './ai.jsx';

/** The four parts of the opportunity score, in a fixed order with a fixed colour each. */
export const PARTS = ['demand', 'digital', 'affordability', 'trigger'];
export const PART_COLOR = { demand: 'var(--viz-1)', digital: 'var(--viz-2)', affordability: 'var(--viz-3)', trigger: 'var(--viz-4)' };

const BLURB = {
  demand: 'How much real, proven business they already have. Log-scaled, because 1,000 reviews is not ten times better than 100.',
  digital: 'The gap between that and their online presence. This is the part you sell.',
  affordability: 'What a business in this category is typically worth to a full-service agency.',
  trigger: 'Why now rather than next quarter.',
};

/** The opportunity score as one bar: each part's points, out of the hundred available. */
export function OpportunityBar({ breakdown, className }) {
  return (
    <div
      className={cx('flex h-2 gap-0.5 overflow-hidden rounded-full bg-viz-track', className)}
      role="img"
      aria-label={PARTS.map((p) => (breakdown[p]?.label || p) + ' ' + (breakdown[p]?.points || 0) + ' of ' + (breakdown[p]?.max || 0)).join(', ')}
    >
      {PARTS.map((p) =>
        (breakdown[p]?.points || 0) > 0 ? (
          <Tooltip key={p} content={(breakdown[p]?.label || p) + ': ' + breakdown[p].points + ' of ' + breakdown[p].max}>
            <span className="h-full bg-(color:--seg) w-(--w)" style={{ '--w': breakdown[p].points + '%', '--seg': PART_COLOR[p] }} />
          </Tooltip>
        ) : null
      )}
    </div>
  );
}

export function OpportunityLegend({ breakdown, className }) {
  return (
    <ul className={cx('flex flex-wrap gap-x-4 gap-y-1 text-xs', className)}>
      {PARTS.map((p) => (
        <li key={p} className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-[2px] bg-(color:--seg)" style={{ '--seg': PART_COLOR[p] }} aria-hidden="true" />
          <span className="text-muted">{breakdown[p]?.label || p}</span>
          <span className="tabular font-medium text-fg">{breakdown[p]?.points ?? 0}</span>
          <span className="tabular text-faint">/ {breakdown[p]?.max ?? 0}</span>
        </li>
      ))}
    </ul>
  );
}

/** Points as written: whole when whole, two decimals at most (the log-scaled ones are fractional). */
export const pts = (n) => (Number.isInteger(Number(n)) ? String(n) : String(Math.round(Number(n) * 100) / 100));

/** One scored line: the points it earned, what it is, and the evidence behind it. */
function Signal({ points, label, detail, max }) {
  const positive = points > 0;
  return (
    <li className="flex gap-3 border-b border-line py-2 text-sm last:border-b-0">
      <span className={cx('tabular w-14 shrink-0 text-right font-semibold', positive ? 'text-good-fg' : points < 0 ? 'text-bad-fg' : 'text-faint')}>
        {positive ? '+' : ''}
        {pts(points)}
        {max != null ? <span className="font-normal text-faint">/{max}</span> : null}
      </span>
      <span className="min-w-0 flex-1 text-fg">
        {label}
        {detail ? <span className="block text-xs leading-snug text-muted">{detail}</span> : null}
      </span>
    </li>
  );
}

/** A component's signals as one bar, a segment per signal that earned points. */
function SignalBar({ signals, max, color }) {
  const earned = signals.filter((s) => s.points > 0);
  if (!max) return null;
  return (
    <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-viz-track" aria-hidden="true">
      {earned.map((s, i) => (
        <span key={i} className="h-full bg-(color:--seg) w-(--w)" style={{ '--w': Math.min(100, (s.points / max) * 100) + '%', '--seg': color }} />
      ))}
    </div>
  );
}

/**
 * "Can a big deal close here this week" - kept apart from the score above. It
 * ranks the hot list and never qualifies anything.
 */
export function DealCard({ deal }) {
  const parts = [
    ['Deal size', deal.size, 40, 'Category value, scale in reviews, number of branches'],
    ['Visible pain', deal.pain, 35, 'How sellable the gaps are, plus anything urgent they can see today'],
    ['Reachable owner', deal.reach, 25, 'A mobile or WhatsApp number, verified facts, owner-run'],
  ];
  const band = dealBand(deal, deal.score);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-base font-semibold tracking-tight">Deal readiness</h3>
        <Badge tone={band}>{band}</Badge>
        <span className="tabular text-base font-semibold text-fg">{deal.score}</span>
        <span className="text-xs text-faint">/ 100</span>
      </div>
      <p className="mt-1 text-xs leading-snug text-muted">
        Size, visible pain and a reachable decision maker. Ranks the hot list only - it never qualifies a lead.
      </p>
      <ul className="mt-3 flex flex-col gap-3">
        {parts.map(([label, pts, max, detail]) => (
          <li key={label}>
            <div className="flex items-baseline gap-2 text-sm">
              <span className="flex-1 text-fg">{label}</span>
              <span className="tabular font-semibold text-fg">{pts ?? 0}</span>
              <span className="tabular text-xs text-faint">/ {max}</span>
            </div>
            <Meter value={pts ?? 0} max={max} tone={band} label={label} className="mt-1.5" />
            <p className="mt-1 text-xs text-muted">{detail}</p>
          </li>
        ))}
      </ul>
      {(deal.reasons || []).length > 0 ? (
        <ul className="mt-3 flex flex-col gap-1">
          {deal.reasons.map((r, i) => (
            <Point key={i} tone="good">
              {r}
            </Point>
          ))}
        </ul>
      ) : null}
      {(deal.blockers || []).length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {deal.blockers.map((b, i) => (
            <Point key={i} tone="bad">
              <span className="text-bad-fg">Held back:</span> {b}
            </Point>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/** What is evidenced about this record, and what is still unknown. */
export function ConfidenceCard({ lead }) {
  const c = lead.confidence_breakdown;
  if (!c || (!c.signals?.length && !c.missing?.length)) return null;
  const tone = confidenceTone(lead.confidenceLevel);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-base font-semibold tracking-tight">Data confidence</h3>
        <Badge tone={tone}>{lead.confidenceLevel || 'low'}</Badge>
        <span className="tabular text-base font-semibold text-fg">{lead.confidence}%</span>
      </div>
      <p className="mt-1 text-xs leading-snug text-muted">
        How much of this record is evidenced rather than assumed. Unknown counts for nothing. Under {ASSIGN_FLOOR}% a lead cannot be assigned
        to a rep.
      </p>
      <Meter value={lead.confidence} max={100} tone={tone} label="Data confidence" className="mt-3" />
      {(c.signals || []).length > 0 ? (
        <ul className="mt-2 flex flex-col">
          {c.signals.map((s, i) => (
            <Signal key={i} points={s.points} label={s.label} detail={s.detail} />
          ))}
        </ul>
      ) : null}
      {(c.missing || []).length > 0 ? (
        <>
          <div className="mt-3 text-2xs font-medium uppercase tracking-wider text-faint">Not yet known</div>
          <ul className="mt-1 flex flex-col">
            {c.missing.map((m, i) => (
              <li key={i} className="flex gap-3 border-b border-line py-2 text-sm last:border-b-0">
                <span className="tabular w-14 shrink-0 text-right text-faint">{m.worth ? '+' + m.worth : ''}</span>
                <span className="min-w-0 flex-1 text-muted">{m.label}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}

/**
 * The score has to be arguable. A rep who cannot see why a lead is a 78 will
 * not trust the ranking, and a team lead cannot retune weights they cannot see.
 *
 * Three cards, one per number - opportunity, confidence, deal readiness - and
 * nothing here adds them together.
 */
export default function ScoreTab({ breakdown, lead }) {
  if (!breakdown || !breakdown.demand) {
    return (
      <EmptyState compact icon={ChartNoAxesColumn} title="No score breakdown yet">
        No score breakdown is stored for this lead yet. Verifying it, or saving its details, scores it.
      </EmptyState>
    );
  }

  const total = breakdown.total ?? lead?.score ?? 0;

  return (
    <div className="flex flex-col gap-3">
      <Card className="p-4">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-base font-semibold tracking-tight">Opportunity</h3>
          <Badge tone={tierTone(breakdown.tier)}>Tier {breakdown.tier}</Badge>
          <span className="tabular text-base font-semibold text-fg">{total}</span>
          <span className="text-xs text-faint">/ 100</span>
        </div>
        <p className="mt-1 text-xs text-muted">{TIER_MEANING[breakdown.tier] || 'Only in volume'}. Is this business worth selling to.</p>
        <OpportunityBar breakdown={breakdown} className="mt-3" />
        <OpportunityLegend breakdown={breakdown} className="mt-2" />
      </Card>

      {lead?.disqualified ? (
        <Callout tone="bad" title="Disqualified.">
          {lead.disqualify_reason}
        </Callout>
      ) : null}

      {PARTS.map((p) => {
        const b = breakdown[p];
        if (!b) return null;
        return (
          <Card className="p-4" key={p}>
            <div className="flex items-center gap-2">
              <span className="size-2 shrink-0 rounded-[2px] bg-(color:--seg)" style={{ '--seg': PART_COLOR[p] }} aria-hidden="true" />
              <h3 className="flex-1 text-sm font-semibold">{b.label}</h3>
              <span className="tabular text-sm font-semibold text-fg">{b.points}</span>
              <span className="tabular text-xs text-faint">/ {b.max}</span>
            </div>
            <p className="mt-1 text-xs leading-snug text-muted">{BLURB[p]}</p>
            <div className="mt-2.5">
              <SignalBar signals={b.signals || []} max={b.max} color={PART_COLOR[p]} />
            </div>
            {(b.signals || []).length === 0 ? (
              <p className="mt-2 text-xs text-muted">Nothing scored here.</p>
            ) : (
              <ul className="mt-1 flex flex-col">
                {b.signals.map((s, i) => (
                  <Signal key={i} points={s.points} label={s.label} detail={s.detail} />
                ))}
              </ul>
            )}
          </Card>
        );
      })}

      <ConfidenceCard lead={lead} />

      {breakdown.deal ? <DealCard deal={breakdown.deal} /> : null}

      <p className="text-xs leading-snug text-muted">
        Scored with config v{breakdown.configVersion} on {dateTime(breakdown.scoredAt)}. Weights live in Settings and every change creates a
        new version, so an old score can always be explained.
      </p>
    </div>
  );
}
