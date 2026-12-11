import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CircleHelp, ClipboardCheck, Compass, DatabaseZap, Flame, Globe, PanelRightOpen, Radar, RefreshCw, SquareKanban, Trophy } from 'lucide-react';
import api, { getActingUser } from '../api.js';
import { useApp, useLeads, useLeadsChanged, useSweeps } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { QUEUES } from '../lib/queues.js';
import { daysOverdue, humanize, initials, money, timeAgo, usdWhole } from '../lib/format.js';
import { useInterval } from '../lib/hooks.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Badge } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { CountUp, Meter, StatTile } from '../ui/Figures.jsx';
import { Card, CardHeader, EmptyState, Overline, Page, Skeleton } from '../ui/Surface.jsx';
import { Tooltip } from '../ui/Tooltip.jsx';
import { FunnelBars, SegmentedBar } from '../ui/charts/Bars.jsx';
import { Columns } from '../ui/charts/Columns.jsx';
import { ScoreTriplet } from '../features/lead/pips.jsx';
import { ActivityPanel, CategoriesPanel, ReadinessPanel, TeamPanel } from '../features/overview/Panels.jsx';

const STATUS_TONE = { done: 'good', failed: 'bad', cancelled: 'neutral', running: 'accent', queued: 'accent' };
const STAGE_TICK = { todo: 'To do', in_discussion: 'Disc.', follow_up_1: 'FU 1', follow_up_2: 'FU 2', follow_up_3: 'FU 3', success: 'Won', failed: 'Lost' };
const STAGE_COLOR = { success: 'var(--won)', failed: 'var(--lost)' };

/** One card of the page's single staggered entrance. */
function Rise({ i, className, children }) {
  return (
    <div className={cx('animate-rise [animation-delay:calc(var(--i)*45ms)]', className)} style={{ '--i': i }}>
      {children}
    </div>
  );
}

function ListSkeleton({ rows = 4 }) {
  return (
    <div className="flex flex-col gap-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-10" />
      ))}
    </div>
  );
}

/** The "this opens the lead" marker at the end of a clickable row. */
function OpenHint({ always }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm border border-line-strong px-2 text-xs font-medium text-muted transition-colors duration-150 group-hover:border-faint group-hover:text-fg',
        !always && 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
      )}
    >
      <Icon icon={PanelRightOpen} />
      Open
    </span>
  );
}

/** "updated 12s ago", kept current while the page is open. */
function Freshness({ at, onRefresh, busy }) {
  const [, tick] = useState(0);
  useInterval(() => tick((n) => n + 1), 5000);
  const secs = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
  const text = secs == null ? 'loading' : secs < 5 ? 'just now' : secs < 60 ? secs + 's ago' : Math.round(secs / 60) + 'm ago';
  return (
    <Tooltip content="Refreshes every minute, and whenever a lead changes anywhere in the app.">
      <button
        type="button"
        onClick={onRefresh}
        className="flex h-8 items-center gap-2 rounded-sm px-2 text-xs text-muted transition-colors duration-150 hover:bg-wash-strong hover:text-fg"
        aria-label={'Live, updated ' + text + '. Refresh now'}
      >
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
          <span className="relative size-2 rounded-full bg-good" />
        </span>
        <span>
          Live · <span className="tabular">{text}</span>
        </span>
        <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" className={busy ? 'animate-spin' : ''} />
      </button>
    </Tooltip>
  );
}

/** A queue's count as a compact, clickable cell. */
function QueueCell({ to, icon, label, value }) {
  return (
    <Link to={to} className="group flex min-w-0 flex-col gap-1 rounded-md border border-line bg-raised px-3 py-2.5 transition-colors duration-150 hover:border-line-strong hover:bg-raised-hover">
      <span className="flex items-center gap-1.5 text-xs text-muted group-hover:text-fg">
        <Icon icon={icon} className="text-faint" />
        <span className="truncate">{label}</span>
      </span>
      <span className="tabular text-lg font-semibold tracking-tight text-fg">{value == null ? '-' : Number(value).toLocaleString()}</span>
    </Link>
  );
}

/**
 * The first screen. Every number is counted by the server from live leads,
 * every chart opens the list behind it, and the page keeps itself current.
 */
export default function Overview() {
  const app = useApp();
  const { counts, openLead } = useLeads();
  const { liveRun, sweeping } = useSweeps();
  const [data, setData] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);

  const inFlight = useRef(null);
  const load = useCallback(async () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    // Each panel stands on its own: one endpoint failing must not blank the page.
    const settle = (p) => p.catch(() => null);
    setBusy(true);
    const [funnel, due, bands, foreign, hot, runs, found, verified, qualified, reps, hotFacets] = await Promise.all([
      settle(api.funnel()),
      settle(api.due()),
      settle(api.scoreBands()),
      settle(api.foreignDealsMetrics()),
      settle(api.listLeads({ ...QUEUES.hot.params, limit: 7 }, ctrl.signal)),
      settle(api.listRuns(500)),
      settle(api.leadCount({ includeDisqualified: 'true' }, ctrl.signal)),
      settle(api.leadCount({ discoveryStatus: 'verified,qualified', includeDisqualified: 'true' }, ctrl.signal)),
      settle(api.leadCount({ discoveryStatus: 'qualified' }, ctrl.signal)),
      settle(api.repStats()),
      settle(api.leadFacets(QUEUES.hot.params, ctrl.signal)),
    ]);
    if (ctrl.signal.aborted) return;
    setData({ funnel, due, bands, foreign, hot, runs, found: found?.count, verified: verified?.count, qualified: qualified?.count, reps, hotTiers: hotFacets?.tiers || null });
    setUpdatedAt(Date.now());
    setRefreshKey((k) => k + 1);
    setBusy(false);
  }, []);

  useEffect(() => {
    load();
    return () => inFlight.current?.abort();
  }, [load]);
  useLeadsChanged(load);
  // Live: the numbers stay current while the page is open (never while the tab is hidden).
  useInterval(load, 60000);
  // A sweep finishing changes almost every number on this page.
  useEffect(() => {
    if (liveRun?.status === 'done') load();
  }, [liveRun?.status, load]);

  const me = app.users.find((u) => u.id === getActingUser()) || app.currentUser;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  const stageCount = (id) => data?.funnel?.stages.find((s) => s.stage === id)?.count || 0;
  const onBoard = data?.funnel?.total ?? null;
  const wonCount = stageCount('success');
  const lostCount = stageCount('failed');
  const winRate = wonCount + lostCount ? Math.round((wonCount / (wonCount + lostCount)) * 100) : null;
  const revenue = data?.bands ? data.bands.bands.reduce((a, b) => a + b.revenue, 0) : null;
  const overdue = data?.due || [];
  const stageLabel = Object.fromEntries(app.stages.map((s) => [s.id, s.label]));

  const funnelSteps =
    data?.funnel && data.found != null
      ? [
          { key: 'found', label: 'Found', count: data.found, hint: 'Every business a sweep brought back', to: '/discovery' },
          { key: 'verified', label: 'Confirmed real', count: data.verified, hint: 'Checked against a directory or by a person', to: '/review?queue=enrich' },
          { key: 'qualified', label: 'Qualified', count: data.qualified, hint: 'Real demand and a gap we sell into', to: '/review?queue=review' },
          { key: 'board', label: 'On a board', count: onBoard, hint: 'Approved by a team lead', to: '/board' },
          { key: 'talking', label: 'In conversation', count: Math.max(0, (onBoard || 0) - stageCount('todo')), hint: 'Moved past To Do', to: '/board' },
          { key: 'won', label: 'Won', count: wonCount, tone: 'good', hint: 'Closed with an amount', to: '/board' },
        ]
      : null;

  // The board by stage, for the tile's mini chart.
  const stageBars = useMemo(
    () =>
      (data?.funnel?.stages || []).map((s) => ({
        key: s.stage,
        label: s.label,
        tick: STAGE_TICK[s.stage] || s.label,
        value: s.count,
        color: STAGE_COLOR[s.stage],
        to: '/board',
      })),
    [data?.funnel]
  );

  // Overdue leads by owner, for the tile's mini chart.
  const overdueBars = useMemo(() => {
    const by = new Map();
    for (const d of overdue) by.set(d.assignee || 'Unassigned', (by.get(d.assignee || 'Unassigned') || 0) + 1);
    return [...by.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, n], _, all) => ({
        key: name,
        label: name,
        tick: all.length <= 4 ? name : name === 'Unassigned' ? '-' : initials(name),
        value: n,
        color: 'var(--bad)',
        to: '/board',
      }));
  }, [overdue]);

  const empty = data && data.found === 0;

  return (
    <Page wide>
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <Overline>{today}</Overline>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg">
            {greeting}
            {me?.name ? ', ' + me.name.split(' ')[0] : ''}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Freshness at={updatedAt} onRefresh={load} busy={busy} />
          <Button to="/discovery" icon={Compass} variant="secondary">
            {sweeping ? 'Watch the sweep' : 'Start a sweep'}
          </Button>
          <Button to="/review" icon={Flame} variant="primary">
            Hot list
          </Button>
        </div>
      </header>

      <div className="mt-5 grid grid-cols-12 gap-4">
        {/* the one hero figure */}
        <Rise i={0} className="col-span-12 lg:col-span-5">
          <Card className="flex h-full flex-col p-5">
            <div className="flex items-center gap-2">
              <Icon icon={Flame} className="text-good-fg" />
              <Overline>Close this week</Overline>
            </div>
            <Link to="/review" className="mt-3 flex items-end gap-3 rounded-md">
              <span className="text-hero font-semibold tracking-tighter text-fg">
                {counts.hot == null ? <Skeleton className="h-14 w-24" /> : <CountUp value={counts.hot} />}
              </span>
              <span className="pb-2 text-sm text-muted">ready to close</span>
            </Link>
            {data?.hotTiers?.some((t) => t.count > 0) ? (
              <SegmentedBar
                className="mt-4"
                parts={data.hotTiers.map((t) => ({
                  key: t.value,
                  label: t.value,
                  value: t.count,
                  hint: t.value === 'T1' ? 'High ticket' : t.value === 'T2' ? 'Mid ticket' : 'Low ticket',
                }))}
              />
            ) : null}
            <div className="mt-auto grid grid-cols-3 gap-2 pt-5">
              <QueueCell to="/review?queue=review" icon={ClipboardCheck} label="To review" value={counts.review} />
              <QueueCell to="/review?queue=enrich" icon={DatabaseZap} label="Need data" value={counts.enrich} />
              <QueueCell to="/review?queue=confirm" icon={CircleHelp} label="Unconfirmed" value={counts.confirm} />
            </div>
          </Card>
        </Rise>

        <Rise i={1} className="col-span-12 lg:col-span-7">
          <Card className="h-full">
            <CardHeader title="Found → won" />
            <div className="px-3 pb-3 pt-2">
              {!data ? (
                <div className="flex flex-col gap-2 p-1">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <Skeleton key={i} className="h-6" />
                  ))}
                </div>
              ) : funnelSteps ? (
                <FunnelBars steps={funnelSteps} labelWidth="w-32" />
              ) : (
                <EmptyState compact title="Funnel unavailable" heading="h3" />
              )}
            </div>
          </Card>
        </Rise>

        <Rise i={2} className="col-span-12 sm:col-span-6 xl:col-span-3">
          <StatTile className="h-full" icon={SquareKanban} label="On the board" value={onBoard == null ? <Skeleton className="h-8 w-16" /> : <CountUp value={onBoard} />}>
            {stageBars.length ? <Columns compact data={stageBars} height={52} unit="leads" label="Board by stage" emptyText="Empty" className="mt-auto pt-2" /> : null}
          </StatTile>
        </Rise>
        <Rise i={3} className="col-span-12 sm:col-span-6 xl:col-span-3">
          <StatTile
            className="h-full"
            icon={CalendarClock}
            label="Overdue"
            value={!data ? <Skeleton className="h-8 w-16" /> : <CountUp value={overdue.length} />}
            badge={overdue.length > 0 ? <Badge tone="bad" dot>call</Badge> : null}
          >
            {data ? <Columns compact data={overdueBars} height={52} unit="overdue" label="Overdue by owner" emptyText="All clear" className="mt-auto pt-2" /> : null}
          </StatTile>
        </Rise>
        <Rise i={4} className="col-span-12 sm:col-span-6 xl:col-span-3">
          <StatTile className="h-full" icon={Trophy} label="Won" value={revenue == null ? <Skeleton className="h-8 w-24" /> : <CountUp value={revenue} format={(n) => money(Math.round(n), app.tenant?.currency)} />}>
            <div className="mt-auto flex items-center justify-between pt-2 text-xs text-muted">
              <span className="tabular">
                <span className="font-medium text-fg">{wonCount}</span> won · <span className="font-medium text-fg">{lostCount}</span> lost
              </span>
              <span className="tabular">{winRate == null ? '-' : winRate + '% win'}</span>
            </div>
            <Meter value={winRate || 0} max={100} tone="good" label="Win rate" className="mt-2" />
          </StatTile>
        </Rise>
        <Rise i={5} className="col-span-12 sm:col-span-6 xl:col-span-3">
          <Link to="/foreign-deals" className="block h-full rounded-lg">
            <StatTile
              icon={Globe}
              label="Foreign pipeline"
              className="h-full transition-colors duration-150 hover:border-line-strong"
              value={!data ? <Skeleton className="h-8 w-24" /> : data.foreign ? <CountUp value={data.foreign.pipelineValueUsd} format={usdWhole} /> : '-'}
            >
              <div className="mt-2 flex items-center justify-between text-xs text-muted">
                <span>
                  <span className="tabular font-medium text-fg">{data?.foreign?.activeVerifiedDeals ?? '-'}</span> verified
                </span>
                <span className="tabular">{data?.foreign ? '$' + Number(data.foreign.tokenRunCostUsd || 0).toFixed(2) + ' AI' : ''}</span>
              </div>
            </StatTile>
          </Link>
        </Rise>

        <Rise i={6} className="col-span-12 xl:col-span-8">
          <ActivityPanel runs={data ? data.runs || [] : null} />
        </Rise>
        <Rise i={7} className="col-span-12 xl:col-span-4">
          <ReadinessPanel refreshKey={refreshKey} />
        </Rise>

        <Rise i={8} className="col-span-12 xl:col-span-7">
          <Card className="h-full">
            <CardHeader
              title="Close this week"
              actions={
                <Button to="/review" size="sm" variant="ghost">
                  All {counts.hot ?? ''}
                </Button>
              }
            />
            {!data ? (
              <ListSkeleton rows={6} />
            ) : !data.hot || data.hot.length === 0 ? (
              <EmptyState
                compact
                icon={Flame}
                heading="h3"
                title={empty ? 'No leads yet' : 'Nothing ready yet'}
                action={
                  <Button to={empty ? '/discovery' : '/review?queue=enrich'} variant="primary" size="sm">
                    {empty ? 'Run a sweep' : 'Open Needs data'}
                  </Button>
                }
              />
            ) : (
              <ol className="flex flex-col px-2 pb-2 pt-1">
                {data.hot.map((l, i) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => openLead(l.id)}
                      aria-label={'Open ' + l.name}
                      className="group grid w-full grid-cols-[20px_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-wash"
                    >
                      <span className="tabular text-right text-xs text-faint">{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-fg">{l.name}</span>
                        <span className="block truncate text-xs text-muted">{l.pitch || l.category}</span>
                      </span>
                      <ScoreTriplet lead={l} className="hidden shrink-0 flex-nowrap sm:flex" />
                      <OpenHint />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </Rise>

        <div className="col-span-12 flex flex-col gap-4 xl:col-span-5">
          <Rise i={9}>
            <Card>
              <CardHeader title="Overdue" />
              {!data ? (
                <ListSkeleton rows={3} />
              ) : overdue.length === 0 ? (
                <EmptyState compact icon={CalendarClock} heading="h3" title="Nothing overdue" />
              ) : (
                <ul className="flex flex-col px-2 pb-2 pt-1">
                  {overdue.slice(0, 5).map((d) => {
                    const days = daysOverdue(d.next_due_at);
                    return (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => openLead(d.id)}
                          aria-label={'Open ' + d.name}
                          className="group grid w-full grid-cols-[24px_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-wash"
                        >
                          <Avatar name={d.assignee} size="md" title={false} />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-fg">{d.name}</span>
                            <span className="block truncate text-xs text-muted">{stageLabel[d.stage] || humanize(d.stage)}</span>
                          </span>
                          <Badge tone="bad" className="tabular">
                            {days < 1 ? 'today' : days + 'd'}
                          </Badge>
                          <OpenHint />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </Rise>

          <Rise i={10}>
            <Card>
              <CardHeader
                title="Recent sweeps"
                actions={
                  <Button to="/discovery" size="sm" variant="ghost">
                    Discovery
                  </Button>
                }
              />
              {!data ? (
                <ListSkeleton rows={3} />
              ) : !data.runs || data.runs.length === 0 ? (
                <EmptyState compact icon={Radar} heading="h3" title="No sweeps yet" />
              ) : (
                <ul className="flex flex-col px-2 pb-2 pt-1">
                  {data.runs.slice(0, 4).map((r) => (
                    <li key={r.id}>
                      <Link to="/discovery" className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-2 py-2 transition-colors duration-150 hover:bg-wash">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-fg">{r.area_label}</span>
                          <span className="block truncate text-xs text-muted">{timeAgo(r.created_at)}</span>
                        </span>
                        <span className="tabular text-right text-sm font-medium text-fg">
                          +{Number(r.new_count || 0).toLocaleString()}
                        </span>
                        <span data-tone={STATUS_TONE[r.status] || 'neutral'} className="size-2 rounded-full bg-tone" title={r.status} aria-label={r.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </Rise>
        </div>

        <Rise i={11} className="col-span-12 xl:col-span-7">
          <CategoriesPanel refreshKey={refreshKey} />
        </Rise>
        <Rise i={12} className="col-span-12 xl:col-span-5">
          <TeamPanel reps={data ? data.reps || [] : null} />
        </Rise>
      </div>
    </Page>
  );
}
