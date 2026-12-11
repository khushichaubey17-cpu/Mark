import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChartColumn, Compass, Rows3, Users } from 'lucide-react';
import api from '../../api.js';
import { useApp } from '../../app/context.js';
import { useStoredState } from '../../lib/hooks.js';
import { QUEUES, queueHref, queueParams } from '../../lib/queues.js';
import { valueTierTone } from '../../lib/bands.js';
import { money } from '../../lib/format.js';
import { Icon } from '../../ui/Icon.jsx';
import { Avatar } from '../../ui/Avatar.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button, IconButton } from '../../ui/Button.jsx';
import { Meter } from '../../ui/Figures.jsx';
import { Card, CardHeader, EmptyState, Skeleton } from '../../ui/Surface.jsx';
import { SegmentedControl } from '../../ui/Tabs.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';
import { BarList } from '../../ui/charts/Bars.jsx';
import { Columns, ColumnsTable } from '../../ui/charts/Columns.jsx';

/** A figure in a panel's headline row. */
function Figure({ value, label, tone }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        {tone ? <span data-tone={tone} className="size-2 shrink-0 rounded-full bg-tone" aria-hidden="true" /> : null}
        <span className="tabular text-xl font-semibold tracking-tight text-fg">{value}</span>
      </div>
      <div className="truncate text-xs text-muted">{label}</div>
    </div>
  );
}

const dayKey = (d) => {
  const x = new Date(d);
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
};

/* ---------------------------------------------------------------------- */
/* Discovery activity: new leads per day                                   */
/* ---------------------------------------------------------------------- */

const RANGES = [
  { value: 7, label: '7d', every: 1 },
  { value: 14, label: '14d', every: 2 },
  { value: 30, label: '30d', every: 5 },
  { value: 90, label: '90d', every: 15 },
];

/**
 * What discovery brought in, day by day, from the sweep history. A column is
 * the new leads that day; hover for how many sweeps ran and how many
 * businesses they saw. Every column opens Discovery.
 */
export function ActivityPanel({ runs }) {
  const [range, setRange] = useStoredState('leados.overview.range', 14);
  const [asTable, setAsTable] = useState(false);
  const r = RANGES.find((x) => x.value === range) || RANGES[1];

  const days = useMemo(() => {
    const byDay = new Map();
    for (const run of runs || []) {
      const k = dayKey(run.created_at);
      const cur = byDay.get(k) || { fresh: 0, seen: 0, sweeps: 0 };
      cur.fresh += Number(run.new_count || 0);
      cur.seen += Number(run.found_count || 0);
      cur.sweeps += 1;
      byDay.set(k, cur);
    }
    const out = [];
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    for (let i = r.value - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const k = dayKey(d);
      const v = byDay.get(k) || { fresh: 0, seen: 0, sweeps: 0 };
      const idx = r.value - 1 - i;
      out.push({
        key: k,
        value: v.fresh,
        seen: v.seen,
        sweeps: v.sweeps,
        label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
        // Label the last day, and every few before it, so the newest is always named.
        tick: (r.value - 1 - idx) % r.every === 0 ? (r.value <= 7 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) : undefined,
        tip: v.sweeps ? v.sweeps + (v.sweeps === 1 ? ' sweep' : ' sweeps') + ' · ' + v.seen.toLocaleString() + ' businesses seen' : 'No sweeps this day',
        to: '/discovery',
      });
    }
    return out;
  }, [runs, r.value, r.every]);

  const total = days.reduce((n, d) => n + d.value, 0);
  const sweeps = days.reduce((n, d) => n + d.sweeps, 0);
  const best = days.reduce((b, d) => (d.value > (b?.value || 0) ? d : b), null);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="New leads per day"
        actions={
          <>
            <SegmentedControl label="Range" size="sm" value={r.value} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
            <IconButton
              icon={asTable ? ChartColumn : Rows3}
              label={asTable ? 'Show as chart' : 'Show as table'}
              size="sm"
              variant="ghost"
              onClick={() => setAsTable((t) => !t)}
            />
          </>
        }
      />
      <div className="flex flex-1 flex-col gap-4 p-4">
        {runs == null ? (
          <Skeleton className="h-52" />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-4">
              <Figure value={total.toLocaleString()} label={'new, ' + r.value + 'd'} />
              <Figure value={sweeps.toLocaleString()} label={sweeps === 1 ? 'sweep' : 'sweeps'} />
              <Figure value={best ? best.value.toLocaleString() : '-'} label={best ? 'best day' : 'no sweeps'} />
            </div>
            {asTable ? (
              <ColumnsTable data={days} valueLabel="New leads" extra={[{ key: 'sweeps', label: 'Sweeps' }, { key: 'seen', label: 'Seen' }]} />
            ) : (
              <Columns data={days} unit="new leads" label={'New leads per day, last ' + r.value + ' days'} emptyText="No sweeps" />
            )}
          </>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------------- */
/* Deal readiness spread                                                   */
/* ---------------------------------------------------------------------- */

const READINESS_SCOPES = {
  review: { label: 'Review', title: 'Waiting on review', params: { status: 'pending_review', discoveryStatus: 'qualified,verified' } },
  board: { label: 'Board', title: 'On the board', params: { status: 'approved', discoveryStatus: 'qualified' } },
};
const CUTS = [50, 60, 70, 80, 90];

/**
 * How ready the leads are to close, in bands of ten. The bands wear the same
 * colours as every deal chip in the app: hot from 70, warm from 50, cold below.
 * Counted by the server, so the numbers match the queues exactly.
 */
export function ReadinessPanel({ refreshKey }) {
  const [scope, setScope] = useStoredState('leados.overview.readiness', 'review');
  const [bins, setBins] = useState(null);
  const inFlight = useRef(null);

  useEffect(() => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    const p = (READINESS_SCOPES[scope] || READINESS_SCOPES.review).params;
    Promise.all([api.leadCount(p, ctrl.signal), ...CUTS.map((c) => api.leadCount({ ...p, minDeal: String(c) }, ctrl.signal))])
      .then(([all, ...at]) => {
        if (ctrl.signal.aborted) return;
        const n = [all.count, ...at.map((x) => x.count)];
        setBins(n.map((v, i) => (i < n.length - 1 ? v - n[i + 1] : v)));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [scope, refreshKey]);

  const labels = ['Under 50', '50-59', '60-69', '70-79', '80-89', '90+'];
  const ticks = ['<50', '50s', '60s', '70s', '80s', '90+'];
  const band = (i) => (i >= 3 ? 'hot' : i >= 1 ? 'warm' : 'cold');
  const COLOR = { hot: 'var(--hot)', warm: 'var(--warm)', cold: 'var(--cold)' };
  const toFor = (i) => (scope === 'board' ? '/board' : i >= 1 ? '/review' : '/review?queue=review');
  const data = (bins || []).map((v, i) => ({
    key: labels[i],
    label: 'Deal readiness ' + labels[i],
    tick: ticks[i],
    value: v,
    color: COLOR[band(i)],
    tip: band(i) + (scope === 'board' ? ' · open the board' : i >= 1 ? ' · Close this week lists those with a dialable number' : ' · in the review queue'),
    to: toFor(i),
  }));
  const sum = (a, b) => (bins || []).slice(a, b).reduce((n, v) => n + v, 0);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Deal readiness"
        actions={
          <SegmentedControl
            label="Which leads"
            size="sm"
            value={scope}
            onChange={setScope}
            options={Object.entries(READINESS_SCOPES).map(([value, s]) => ({ value, label: s.label, title: s.title }))}
          />
        }
      />
      <div className="flex flex-1 flex-col gap-4 p-4">
        {!bins ? (
          <Skeleton className="h-52" />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-4">
              <Figure value={sum(3, 6).toLocaleString()} label="hot" tone="hot" />
              <Figure value={sum(1, 3).toLocaleString()} label="warm" tone="warm" />
              <Figure value={sum(0, 1).toLocaleString()} label="cold" tone="cold" />
            </div>
            <Columns data={data} unit="leads" label="Leads by deal readiness" emptyText="No leads" />
          </>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------------- */
/* Where the opportunity is                                                */
/* ---------------------------------------------------------------------- */

const CATEGORY_SCOPES = ['hot', 'review', 'enrich'];

/**
 * The categories with the most leads in a queue, counted by the server with
 * that queue's own filters. Each bar opens the queue narrowed to the category.
 */
export function CategoriesPanel({ refreshKey }) {
  const [scope, setScope] = useStoredState('leados.overview.categories', 'hot');
  const [facets, setFacets] = useState(null);
  const inFlight = useRef(null);
  const key = CATEGORY_SCOPES.includes(scope) ? scope : 'hot';

  useEffect(() => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    setFacets(null);
    api
      .leadFacets(queueParams(key), ctrl.signal)
      .then((f) => !ctrl.signal.aborted && setFacets(f))
      .catch(() => {});
    return () => ctrl.abort();
  }, [key, refreshKey]);

  const base = queueHref(key);
  const join = base.includes('?') ? '&' : '?';
  const rows = (facets?.categories || []).slice(0, 8).map((c) => ({
    key: c.value,
    label: c.label,
    value: c.count,
    note: facets.matching ? Math.round((c.count / facets.matching) * 100) + '%' : undefined,
    aside: c.tier ? (
      <Tooltip content={c.tier === 'T1' ? 'High ticket' : c.tier === 'T2' ? 'Mid ticket' : 'Low ticket'}>
        <span>
          <Badge tone={valueTierTone(c.tier)}>{c.tier}</Badge>
        </span>
      </Tooltip>
    ) : (
      <span className="w-8" />
    ),
    to: base + join + 'category=' + encodeURIComponent(c.value),
  }));

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Top categories"
        actions={
          <SegmentedControl
            label="Queue"
            size="sm"
            value={key}
            onChange={setScope}
            options={CATEGORY_SCOPES.map((k) => ({ value: k, label: QUEUES[k].label }))}
          />
        }
      />
      <div className="flex-1 p-3">
        {!facets ? (
          <div className="flex flex-col gap-2 p-1">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-7" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState compact icon={Compass} title="Queue is empty" heading="h3" />
        ) : (
          <>
            <BarList rows={rows} labelWidth="w-44" color="var(--accent)" />
            <Link to={base} className="mt-2 flex items-center gap-1.5 px-1 text-xs text-muted hover:text-fg">
              All {facets.matching.toLocaleString()} in {QUEUES[key].label}
              <Icon icon={ArrowRight} />
            </Link>
          </>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------------- */
/* Team load                                                               */
/* ---------------------------------------------------------------------- */

/**
 * Each rep's open leads against their cap, and what they have closed. The cap
 * is the guard that stops a bulk approval landing 200 leads on one person.
 * Click a rep to open the board on their leads.
 */
export function TeamPanel({ reps }) {
  const app = useApp();
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Team load"
        actions={
          <Button to="/settings?tab=Team" size="sm" variant="ghost" icon={Users}>
            Caps
          </Button>
        }
      />
      <div className="flex-1 p-3">
        {reps == null ? (
          <div className="flex flex-col gap-2 p-1">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : reps.length === 0 ? (
          <EmptyState compact icon={Users} title="No leads assigned" heading="h3" />
        ) : (
          <ul className="flex flex-col">
            {reps.map((r) => {
              const cap = r.cap || 25;
              const load = r.open / cap;
              const tone = r.atCapacity ? 'bad' : load >= 0.8 ? 'warn' : 'accent';
              return (
                <li key={r.id}>
                  <Link
                    to={'/board?owner=' + encodeURIComponent(r.id)}
                    className="group flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors duration-150 hover:bg-wash"
                  >
                    <Avatar name={r.name} title={false} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-fg">{r.name}</span>
                        {r.atCapacity ? (
                          <Badge tone="bad" dot>
                            at cap
                          </Badge>
                        ) : null}
                        <span className="flex-1" />
                        <span className="tabular text-xs text-muted">
                          <span className="font-medium text-fg">{r.open}</span> / {cap}
                        </span>
                      </div>
                      <Meter value={r.open} max={cap} tone={tone} label={r.name + ': ' + r.open + ' of ' + cap + ' open leads'} className="mt-1.5" />
                    </div>
                    <div className="w-28 shrink-0 text-right">
                      <div className="tabular text-sm font-medium text-fg">{money(r.revenue, app.tenant?.currency)}</div>
                      <div className="tabular text-xs text-muted">
                        {r.won} won{r.winRate != null ? ' · ' + r.winRate + '%' : ''}
                      </div>
                    </div>
                    <Icon icon={ArrowRight} className="text-faint opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

