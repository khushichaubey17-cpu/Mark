import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  DollarSign,
  Globe,
  PanelRightOpen,
  RefreshCw,
  Sparkles,
  SquareKanban,
  Trophy,
  Users,
} from 'lucide-react';
import api from '../api.js';
import { useApp, useLeads, useLeadsChanged } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { compact, daysOverdue, humanize, money, shortDate, usd, usdWhole } from '../lib/format.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Badge } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { CountUp, Meter, StatTile } from '../ui/Figures.jsx';
import { Card, CardHeader, Callout, EmptyState, Overline, Page, PageHeader, Skeleton } from '../ui/Surface.jsx';
import { BarList, FunnelBars } from '../ui/charts/Bars.jsx';
import { Table, TableEmpty, Td, Th, Tr } from '../ui/Table.jsx';
import { useToast } from '../ui/Toast.jsx';

const STAGE_TONE = {
  success: 'good',
  failed: 'bad',
};

function sourcePlatformLabel(platform = '') {
  const p = String(platform || '').toLowerCase();
  if (p === 'reddit') return 'Reddit (r/forhire, r/SaaS)';
  if (p === 'twitter_post' || p === 'twitter' || p === 'x') return 'Twitter / 𝕏';
  if (p === 'linkedin_post' || p === 'linkedin') return 'LinkedIn Intent';
  if (p === 'hacker_news' || p === 'hackernews') return 'Hacker News Intent';
  if (p === 'upwork') return 'Upwork High-Ticket';
  if (p === 'web_community') return 'Web Community Radar';
  if (p === 'ted_europa') return 'EU Public / TED';
  if (p === 'sam_gov') return 'SAM.gov Direct';
  return humanize(platform) || 'Web Radar';
}

export default function Analytics() {
  const app = useApp();
  const toast = useToast();
  const { openLead } = useLeads();
  const [data, setData] = useState(null);
  // Source x service rows counted by the server across every foreign deal; null when that report failed.
  const [cohortRows, setCohortRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const inFlight = useRef(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;

    const settle = (p) => p.catch(() => null);
    const FAILED = Symbol('failed');
    try {
      const [
        funnel,
        bands,
        weights,
        losses,
        reps,
        cats,
        quality,
        usage,
        due,
        cohorts,
      ] = await Promise.all([
        settle(api.funnel()),
        settle(api.scoreBands()),
        settle(api.weightSignal()),
        settle(api.lossReasons()),
        settle(api.repStats()),
        settle(api.categoryStats()),
        settle(api.aiQuality()),
        settle(api.usage()),
        settle(api.due()),
        api.foreignCohorts().catch(() => FAILED),
      ]);

      if (ctrl.signal.aborted) return;
      setData({
        funnel: funnel || { stages: [], total: 0, byStatus: {} },
        bands: bands || { bands: [], verdict: 'No score bands data.' },
        weights: weights || { components: [], totalClosed: 0, note: '' },
        losses: losses || { total: 0, reasons: [] },
        reps: reps || [],
        cats: cats || [],
        quality: quality || [],
        usage: usage || { last30Days: [] },
        due: due || [],
      });
      setCohortRows(cohorts === FAILED ? null : cohorts?.cohorts || []);
    } catch (err) {
      if (err.name !== 'AbortError') {
        toast.error('Failed to load analytics: ' + err.message);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
    return () => inFlight.current?.abort();
  }, [load]);

  useLeadsChanged(load);

  const handleRefresh = () => {
    setRefreshing(true);
    load();
  };

  const currency = app.tenant?.currency || 'INR';
  const stageLabel = useMemo(
    () => Object.fromEntries((app.stages || []).map((s) => [s.id, s.label])),
    [app.stages]
  );

  const { funnel, bands, weights, losses, reps, cats, quality, usage, due } = data || {};
  const totalRevenue = useMemo(
    () => (bands?.bands || []).reduce((a, b) => a + (Number(b.revenue) || 0), 0),
    [bands]
  );
  const totalWon = useMemo(
    () => (bands?.bands || []).reduce((a, b) => a + (Number(b.won) || 0), 0),
    [bands]
  );
  const totalSpend30d = useMemo(
    () => (usage?.last30Days || []).reduce((a, b) => a + (Number(b.costUsd) || 0), 0),
    [usage]
  );

  // Source × service, as the server counts it over every stored foreign deal and its linked CRM outcome.
  // Revenue and cost are not attributed here: nothing is estimated or filled in.
  const cohort = useMemo(() => {
    if (!cohortRows?.length) return null;
    const cells = new Map();
    const channels = new Map();
    const services = new Map();
    for (const c of cohortRows) {
      const channel = c.source_platform || 'unknown';
      const service = c.service_category || 'Not classified';
      const n = { discovered: Number(c.discovered) || 0, qualified: Number(c.qualified) || 0, won: Number(c.won) || 0, lost: Number(c.lost) || 0 };
      const key = channel + '::' + service;
      const cell = cells.get(key) || { discovered: 0, qualified: 0 };
      cell.discovered += n.discovered;
      cell.qualified += n.qualified;
      cells.set(key, cell);
      const row = channels.get(channel) || { channel, label: sourcePlatformLabel(channel), discovered: 0, qualified: 0, won: 0, lost: 0 };
      row.discovered += n.discovered;
      row.qualified += n.qualified;
      row.won += n.won;
      row.lost += n.lost;
      channels.set(channel, row);
      services.set(service, (services.get(service) || 0) + n.discovered);
    }
    const rows = [...channels.values()].sort((a, b) => b.qualified - a.qualified || b.discovered - a.discovered);
    const cols = [...services.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const max = Math.max(1, ...[...cells.values()].map((c) => c.qualified));
    return { rows, cols, cells, max };
  }, [cohortRows]);

  const funnelSteps = useMemo(() => {
    if (!funnel?.stages?.length) return [];
    return funnel.stages.map((s) => ({
      key: s.stage,
      label: s.label || humanize(s.stage),
      count: s.count,
      tone: STAGE_TONE[s.stage],
      note: s.pct != null ? `${s.pct}%` : undefined,
      hint: `${s.count} leads in stage "${s.label || s.stage}"`,
    }));
  }, [funnel]);

  const lossBarRows = useMemo(() => {
    if (!losses?.reasons?.length) return [];
    return losses.reasons.map((r) => ({
      key: r.id,
      label: r.label,
      value: r.count,
      display: `${r.count} (${r.pct}%)`,
      tone: r.recyclable ? 'warn' : 'bad',
      hint: r.recyclable ? 'Recyclable timing loss — comes back automatically' : 'Permanent loss reason',
    }));
  }, [losses]);

  return (
    <Page>
      <PageHeader
        title="Analytics"
        description="The only question that matters here is whether the score predicts a close. If it does not, the weights are decoration and need retuning."
        actions={
          <Button
            size="sm"
            variant="secondary"
            icon={RefreshCw}
            loading={refreshing}
            onClick={handleRefresh}
          >
            Refresh
          </Button>
        }
      />

      {loading && !data ? (
        <div className="mt-6 flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <Skeleton key={n} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-64" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
          </div>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-6">
          {/* 1. Metric Tiles */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              icon={SquareKanban}
              label="In the pipeline"
              value={<CountUp value={funnel?.total || 0} />}
              note={
                funnel?.byStatus?.pending_review != null ? (
                  <Link to="/review" className="hover:text-fg">
                    {funnel.byStatus.pending_review} awaiting review
                  </Link>
                ) : (
                  'Active leads in funnel'
                )
              }
            />

            <StatTile
              icon={Trophy}
              label="Won"
              value={<CountUp value={totalWon} />}
              note={`${money(totalRevenue, currency)} booked`}
            />

            <StatTile
              icon={CalendarClock}
              label="Overdue"
              value={<CountUp value={due?.length || 0} />}
              badge={due?.length > 0 ? <Badge tone="bad" dot>needs a call</Badge> : null}
              note="past their next action date"
            />

            <StatTile
              icon={DollarSign}
              label="API spend, 30 days"
              value={usd(totalSpend30d)}
              note={
                usage?.last30Days?.length
                  ? usage.last30Days.map((u) => `${u.provider} ${u.units}`).join(' · ')
                  : 'No billable calls recorded'
              }
            />
          </div>

          {/* 2. Conversion by Score Band (The Primary Truth Test) */}
          <Card>
            <CardHeader
              title="Conversion by score band"
              description="A calibrated score produces higher conversion at Tier A than Tier C. If bands do not separate, adjust weights in Settings."
            />
            <div className="p-4 pt-2">
              <Callout
                tone={
                  /NOT/.test(bands?.verdict || '')
                    ? 'bad'
                    : /predictive/i.test(bands?.verdict || '')
                    ? 'good'
                    : 'info'
                }
                title={
                  /NOT/.test(bands?.verdict || '')
                    ? 'Score separation warning:'
                    : /predictive/i.test(bands?.verdict || '')
                    ? 'Calibrated:'
                    : 'Status:'
                }
                className="mb-4"
              >
                {bands?.verdict || 'Evaluating closed deal cohort...'}
              </Callout>

              <Table label="Conversion by score band table">
                <thead>
                  <tr>
                    <Th>Band</Th>
                    <Th align="right" tip="Total approved leads scored in this band">Leads</Th>
                    <Th align="right" tip="Leads reached terminal stage (won or lost)">Closed</Th>
                    <Th align="right" tip="Won deals with validated commercial outcome">Won</Th>
                    <Th align="right" tip="Win rate = won / closed">Win rate</Th>
                    <Th align="right" tip="Average contract or deal size for closed won">Avg deal</Th>
                    <Th align="right" tip="Cumulative booked revenue in this band">Revenue</Th>
                  </tr>
                </thead>
                <tbody>
                  {(!bands?.bands || bands.bands.length === 0) ? (
                    <TableEmpty colSpan={7}>No score band data available yet.</TableEmpty>
                  ) : (
                    bands.bands.map((b) => (
                      <Tr key={b.band}>
                        <Td>
                          <strong className="font-semibold text-fg">{b.band}</strong>
                        </Td>
                        <Td numeric>{b.leads}</Td>
                        <Td numeric>{b.closed}</Td>
                        <Td numeric>{b.won}</Td>
                        <Td numeric>
                          {b.winRate == null ? (
                            <span className="text-faint">-</span>
                          ) : (
                            <div className="flex items-center justify-end gap-2">
                              <div className="w-16">
                                <Meter label={`Win rate for ${b.band}`} value={b.winRate} max={100} tone={b.winRate >= 30 ? 'good' : 'warn'} />
                              </div>
                              <span className="tabular font-medium text-fg">{b.winRate}%</span>
                            </div>
                          )}
                        </Td>
                        <Td numeric>{b.avgDealSize ? money(b.avgDealSize, currency) : <span className="text-faint">-</span>}</Td>
                        <Td numeric>{b.revenue ? money(b.revenue, currency) : <span className="text-faint">-</span>}</Td>
                      </Tr>
                    ))
                  )}
                </tbody>
              </Table>
            </div>
          </Card>

          {/* 3. Predictive Components & Funnel */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Which score component predicts a close"
                description={weights?.note || 'Difference of average points between won deals and lost deals.'}
              />
              <div className="p-4 pt-2">
                {weights?.totalClosed < 10 ? (
                  <Callout tone="warn" title="Data threshold:">
                    Only {weights?.totalClosed || 0} closed deals recorded so far. A minimum of roughly 30 closed deals is recommended before reweighting signals.
                  </Callout>
                ) : (
                  <div className="flex flex-col gap-3">
                    {(weights?.components || []).map((c) => (
                      <div
                        key={c.component}
                        className="flex flex-col gap-1 rounded-md border border-line bg-panel p-3 transition-colors hover:bg-raised"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <strong className="text-sm font-semibold capitalize text-fg">{c.component}</strong>
                          <div className="flex items-center gap-2">
                            <span className="tabular text-xs text-muted">
                              won {c.avgWon ?? '-'} vs lost {c.avgLost ?? '-'}
                            </span>
                            <Badge
                              tone={c.lift > 2 ? 'good' : c.lift < -2 ? 'bad' : 'neutral'}
                              className="tabular"
                            >
                              {c.lift > 0 ? `+${c.lift}` : c.lift ?? '-'}
                            </Badge>
                          </div>
                        </div>
                        <p className="text-xs text-faint">{c.recommendation}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Funnel"
                description="Drop-off across sales stages from To Do to Closed Won or Lost."
              />
              <div className="p-4 pt-2">
                {funnelSteps.length > 0 ? (
                  <FunnelBars steps={funnelSteps} showStepRate labelWidth="w-32" />
                ) : (
                  <EmptyState compact title="No funnel stages active">
                    Approve leads from Review to see them progress through stages.
                  </EmptyState>
                )}
              </div>
            </Card>
          </div>

          {/* 4. Why Deals Are Lost & AI Prompt Quality */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Why deals are lost"
                description="Required loss reasons logged by reps. Amber entries are timing losses that recycle automatically."
              />
              <div className="p-4 pt-2">
                {losses?.total === 0 ? (
                  <EmptyState compact title="No lost deals recorded yet">
                    When a deal is dropped to Failed Deal, a loss reason must be chosen.
                  </EmptyState>
                ) : (
                  <>
                    <BarList rows={lossBarRows} labelWidth="w-44" />
                    {losses?.reasons?.some((r) => r.recyclable) && (
                      <Callout tone="good" className="mt-4">
                        Amber reasons represent timing pauses, not permanent rejections. Those leads will automatically reappear for re-outreach on their recycle date.
                      </Callout>
                    )}
                  </>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Is the AI actually useful"
                description="Accept rate per prompt type. Under 40% signals that a prompt needs retuning, not that reps are skipping it."
              />
              <div className="p-4 pt-2">
                {(!quality || quality.length === 0) ? (
                  <EmptyState compact icon={Sparkles} title="No feedback logged yet">
                    The Accept, Edit, and Dismiss actions on pre-call briefs and message drafts in the Lead Drawer feed this telemetry.
                  </EmptyState>
                ) : (
                  <div className="flex flex-col divide-y divide-line">
                    {quality.map((q) => {
                      const tone = q.verdict === 'ok' ? 'good' : q.verdict?.startsWith('BROKEN') ? 'bad' : 'neutral';
                      return (
                        <div
                          key={`${q.kind}::${q.stage || 'all'}`}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-fg">
                              {humanize(q.kind)}
                              {q.stage ? <span className="text-muted"> @ {q.stage}</span> : ''}
                            </span>
                            <span className="text-xs text-faint">{q.total} rated drafts</span>
                          </div>
                          <div className="flex items-center gap-3">
                            {q.acceptRate != null ? (
                              <div className="hidden w-20 sm:block">
                                <Meter label={`Accept rate for ${humanize(q.kind)}`} value={q.acceptRate} max={100} tone={tone} />
                              </div>
                            ) : null}
                            <Badge tone={tone} className="tabular font-semibold">
                              {q.acceptRate == null ? '-' : `${q.acceptRate}%`}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* 5. Reps & Categories */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Reps"
                description="Active pipeline load, capacity caps, and win performance by team member."
              />
              <div className="p-4 pt-2">
                <Table label="Sales representatives performance table">
                  <thead>
                    <tr>
                      <Th>Name</Th>
                      <Th align="right" tip="Currently assigned active leads / Max allowed cap">Open / Cap</Th>
                      <Th align="right">Won</Th>
                      <Th align="right">Win rate</Th>
                      <Th align="right">Revenue</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(!reps || reps.length === 0) ? (
                      <TableEmpty colSpan={5}>Nothing assigned to representatives yet.</TableEmpty>
                    ) : (
                      reps.map((r) => (
                        <Tr key={r.id}>
                          <Td>
                            <div className="flex items-center gap-2">
                              <Avatar name={r.name} size="sm" />
                              <span className="font-medium text-fg">{r.name}</span>
                              {r.atCapacity ? (
                                <Badge tone="bad" dot>at cap</Badge>
                              ) : null}
                            </div>
                          </Td>
                          <Td numeric>
                            <span className={r.atCapacity ? 'font-semibold text-bad-fg' : 'text-fg'}>
                              {r.open} / {r.cap || 25}
                            </span>
                          </Td>
                          <Td numeric>{r.won}</Td>
                          <Td numeric>{r.winRate == null ? '-' : `${r.winRate}%`}</Td>
                          <Td numeric>{money(r.revenue, currency)}</Td>
                        </Tr>
                      ))
                    )}
                  </tbody>
                </Table>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Categories"
                description="Performance breakdown of the top 15 highest-grossing business categories."
              />
              <div className="p-4 pt-2">
                <Table label="Top categories performance table" maxHeight="max-h-72">
                  <thead>
                    <tr>
                      <Th>Category</Th>
                      <Th align="right">Leads</Th>
                      <Th align="right" tip="Average opportunity score for leads in this category">Avg score</Th>
                      <Th align="right">Win rate</Th>
                      <Th align="right">Revenue</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(!cats || cats.length === 0) ? (
                      <TableEmpty colSpan={5}>No approved leads in categories yet.</TableEmpty>
                    ) : (
                      cats.slice(0, 15).map((c) => (
                        <Tr key={c.category}>
                          <Td>
                            <span className="truncate text-sm font-medium text-fg">
                              {humanize(c.category)}
                            </span>
                          </Td>
                          <Td numeric>{c.leads}</Td>
                          <Td numeric>{c.avgScore}</Td>
                          <Td numeric>{c.winRate == null ? '-' : `${c.winRate}%`}</Td>
                          <Td numeric>{money(c.revenue, currency)}</Td>
                        </Tr>
                      ))
                    )}
                  </tbody>
                </Table>
              </div>
            </Card>
          </div>

          {/* 6. Source × service: where qualified foreign deals come from */}
          <Card>
            <CardHeader
              title="Source × service"
              description="Which channels turn up qualified foreign deals, and for which service. Each cell reads qualified / discovered; the darker the cell, the more qualified deals. Won and lost come from the linked CRM lead. Revenue and cost are not attributed."
            />
            <div className="p-4 pt-2">
              {cohortRows === null ? (
                <Callout
                  tone="bad"
                  title="This report did not load."
                  actions={
                    <Button size="sm" icon={RefreshCw} onClick={handleRefresh}>
                      Retry
                    </Button>
                  }
                />
              ) : !cohort ? (
                <EmptyState
                  compact
                  icon={Globe}
                  title="No foreign deals yet"
                  action={
                    <Button to="/foreign-deals" variant="primary" size="sm">
                      Open Foreign Deals
                    </Button>
                  }
                >
                  Run a search in Foreign Deals. This grid fills in from what it finds.
                </EmptyState>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-md border border-line">
                    <table className="w-full border-collapse text-sm" aria-label="Qualified foreign deals by source and service">
                      <thead>
                        <tr>
                          <Th>Source</Th>
                          {cohort.cols.map((c) => (
                            <Th key={c} align="center" className="min-w-24 !whitespace-normal !normal-case !tracking-normal leading-tight">
                              {c}
                            </Th>
                          ))}
                          <Th align="right" tip="Qualified of all discovered from this source">
                            Qual rate
                          </Th>
                          <Th align="right" tip="Outcomes of the CRM leads these deals were assigned to">
                            Won / lost
                          </Th>
                        </tr>
                      </thead>
                      <tbody>
                        {cohort.rows.map((r) => (
                          <tr key={r.channel} className="border-t border-line">
                            <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium text-fg">
                              {r.label}
                            </th>
                            {cohort.cols.map((c) => {
                              const cell = cohort.cells.get(r.channel + '::' + c);
                              if (!cell) {
                                return (
                                  <td key={c} className="px-1.5 py-1.5 text-center text-faint">
                                    -
                                  </td>
                                );
                              }
                              const share = cell.qualified / cohort.max;
                              return (
                                <td key={c} className="px-1.5 py-1.5">
                                  <div
                                    className="tabular rounded-xs px-2 py-1.5 text-center text-fg [background:color-mix(in_oklab,var(--accent)_var(--a),transparent)]"
                                    style={{ '--a': Math.round(8 + share * 52) + '%' }}
                                    title={r.label + ' · ' + c + ': ' + cell.qualified + ' qualified of ' + cell.discovered + ' discovered'}
                                  >
                                    <span className="font-semibold">{cell.qualified}</span>
                                    <span className="text-muted"> / {cell.discovered}</span>
                                  </div>
                                </td>
                              );
                            })}
                            <td className="tabular px-3 py-2 text-right text-fg">{Math.round((r.qualified / r.discovered) * 100)}%</td>
                            <td className="tabular px-3 py-2 text-right">
                              <span className="font-medium text-good-fg">{r.won}</span>
                              <span className="text-faint"> / </span>
                              <span className="font-medium text-bad-fg">{r.lost}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>Fewer qualified</span>
                    {[8, 21, 34, 47, 60].map((a) => (
                      <span
                        key={a}
                        className="h-3 w-6 rounded-[2px] [background:color-mix(in_oklab,var(--accent)_var(--a),transparent)]"
                        style={{ '--a': a + '%' }}
                        aria-hidden="true"
                      />
                    ))}
                    <span>More</span>
                  </div>
                </>
              )}
            </div>
          </Card>

          {/* 7. Overdue Right Now */}
          {due && due.length > 0 && (
            <Card>
              <CardHeader
                title="Overdue right now"
                description="The top 20 leads past their scheduled action date. Click any row to open the lead drawer."
                actions={
                  <Button to="/board" size="sm" variant="ghost" iconRight={ArrowRight}>
                    Board
                  </Button>
                }
              />
              <div className="p-4 pt-2">
                <Table label="Overdue leads table">
                  <thead>
                    <tr>
                      <Th>Business</Th>
                      <Th>Stage</Th>
                      <Th>Owner</Th>
                      <Th align="right">Due Date</Th>
                      <Th>
                        <span className="sr-only">Open</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {due.slice(0, 20).map((d) => {
                      const days = daysOverdue(d.next_due_at);
                      return (
                        <Tr key={d.id} onClick={() => openLead(d.id)}>
                          <Td>
                            <span className="font-medium text-fg">{d.name}</span>
                          </Td>
                          <Td>
                            <span className="text-muted">
                              {stageLabel[d.stage] || humanize(d.stage)}
                            </span>
                          </Td>
                          <Td>
                            <div className="flex items-center gap-2">
                              <Avatar name={d.assignee} size="sm" />
                              <span className="text-fg">{d.assignee || 'Unassigned'}</span>
                            </div>
                          </Td>
                          <Td numeric>
                            <div className="flex items-center justify-end gap-2">
                              <span className="tabular text-xs text-muted">
                                {shortDate(d.next_due_at)}
                              </span>
                              <Badge tone="bad" className="tabular">
                                {days < 1 ? 'due today' : `${days}d overdue`}
                              </Badge>
                            </div>
                          </Td>
                          <Td align="right">
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={PanelRightOpen}
                              aria-label={'Open ' + d.name}
                              onClick={(e) => {
                                e.stopPropagation();
                                openLead(d.id);
                              }}
                            >
                              Open
                            </Button>
                          </Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
            </Card>
          )}
        </div>
      )}
    </Page>
  );
}
