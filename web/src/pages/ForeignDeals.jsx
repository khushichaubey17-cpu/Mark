import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Copy,
  DollarSign,
  ExternalLink,
  Eye,
  FileCheck2,
  FileCode,
  FileText,
  Filter,
  Flame,
  Globe,
  Layers,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import api from '../api.js';
import { useApp } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { countryLabel, dateTime, humanize, shortDate, timeAgo, usd, usdWhole } from '../lib/format.js';
import { copyText } from '../lib/hooks.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Badge } from '../ui/Badge.jsx';
import { Button, IconButton } from '../ui/Button.jsx';
import { CountUp, Meter, ScoreRing, StatTile } from '../ui/Figures.jsx';
import { Card, CardHeader, Callout, EmptyState, KV, KVRow, Overline, Page, PageHeader, Skeleton } from '../ui/Surface.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import { Field, Textarea } from '../ui/Field.jsx';
import { Select } from '../ui/Select.jsx';
import { Sheet } from '../ui/Sheet.jsx';
import { Table, TableEmpty, Td, Th, Tr } from '../ui/Table.jsx';
import { SegmentedControl, TabPanel, Tabs } from '../ui/Tabs.jsx';
import { useToast } from '../ui/Toast.jsx';

function sourceLabel(platform = '') {
  const p = String(platform || '').toLowerCase();
  if (p === 'reddit') return { label: 'Reddit (r/forhire, r/SaaS)', tone: 'warn', tag: 'r/' };
  if (p === 'twitter_post' || p === 'twitter' || p === 'x') return { label: 'Twitter / 𝕏', tone: 'neutral', tag: '𝕏' };
  if (p === 'linkedin_post' || p === 'linkedin') return { label: 'LinkedIn Intent', tone: 'info', tag: 'in' };
  if (p === 'hacker_news' || p === 'hackernews') return { label: 'Hacker News Intent', tone: 'warn', tag: 'HN' };
  if (p === 'upwork') return { label: 'Upwork High-Ticket', tone: 'good', tag: 'Up' };
  if (p === 'web_community') return { label: 'Web Community Radar', tone: 'accent', tag: 'web' };
  if (p === 'ted_europa') return { label: 'EU Public / TED', tone: 'accent', tag: 'EU' };
  if (p === 'sam_gov') return { label: 'SAM.gov Direct', tone: 'good', tag: 'US' };
  return { label: humanize(platform) || 'Web Radar', tone: 'neutral', tag: 'web' };
}

function formatBudget(deal) {
  const curr = deal.currency === 'EUR' ? '€' : deal.currency === 'GBP' ? '£' : '$';
  if (deal.isBudgetDisclosed && deal.disclosedBudget) {
    return `${curr}${Number(deal.disclosedBudget).toLocaleString()} (Disclosed)`;
  }
  const min = deal.estimatedBudgetMin;
  const max = deal.estimatedBudgetMax;
  if (min && max) return `${curr}${Number(min).toLocaleString()}–${curr}${Number(max).toLocaleString()} (Estimated)`;
  if (min || max) return `${min ? 'from' : 'up to'} ${curr}${Number(min || max).toLocaleString()} (Estimated)`;
  return 'Budget not disclosed or estimated';
}

const STATUS_OPTIONS = [
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'ASSIGNED_TO_SALES', label: 'Assigned to reps' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'PENDING_EVALUATION', label: 'Needs verification' },
  { value: 'all', label: 'All records' },
];

const PLATFORM_OPTIONS = [
  { value: 'all', label: 'All channels' },
  { value: 'reddit', label: 'Reddit (r/forhire, r/SaaS)' },
  { value: 'twitter_post', label: 'Twitter / 𝕏' },
  { value: 'linkedin_post', label: 'LinkedIn' },
  { value: 'hacker_news', label: 'Hacker News' },
  { value: 'upwork', label: 'Upwork High-Ticket' },
  { value: 'web_community', label: 'Web Community Radar' },
];

const MIN_SCORE_OPTIONS = [
  { value: '70', label: 'Min score: 70' },
  { value: '80', label: 'Min score: 80' },
  { value: '85', label: 'Min score: 85' },
  { value: 'all', label: 'Min score: Any' },
];

const FRESHNESS_OPTIONS = [
  { value: 'all', label: 'Freshness: All' },
  { value: '24h', label: '< 24 Hours' },
  { value: '72h', label: '24–72 Hours' },
  { value: '7d', label: '3–7 Days' },
];

const DOSSIER_TABS = [
  { value: 'overview', label: 'Rubric & Evidence', icon: FileCheck2 },
  { value: 'strategy', label: 'Strategy & Pitch', icon: Sparkles },
  { value: 'audit', label: 'Token Audit', icon: Layers },
];

export default function ForeignDeals() {
  const toast = useToast();
  const app = useApp();

  const [deals, setDeals] = useState([]);
  // Null until the server answers: these tiles never show a number the API did not send.
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  // ?deal=<id> opens that deal's dossier: the review queue's "Assign in CRM" lands here.
  const [params] = useSearchParams();
  const dealParam = params.get('deal');

  // Filter state
  const [statusFilter, setStatusFilter] = useState('QUALIFIED');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [countryFilter, setCountryFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [minScoreFilter, setMinScoreFilter] = useState('70');
  const [freshnessFilter, setFreshnessFilter] = useState('all');

  // Dossier Sheet state
  const [selectedDealId, setSelectedDealId] = useState(null);
  const [dossierDeal, setDossierDeal] = useState(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [activeDossierTab, setActiveDossierTab] = useState('overview');

  // Assign modal state
  const [assignDeal, setAssignDeal] = useState(null);
  const [selectedRepId, setSelectedRepId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [assigning, setAssigning] = useState(false);

  // Re-scoring state
  const [rescoringId, setRescoringId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (countryFilter !== 'all') params.country = countryFilter;
      if (categoryFilter !== 'all') params.category = categoryFilter;
      if (platformFilter !== 'all') params.platform = platformFilter;
      if (minScoreFilter !== 'all' && !['REJECTED', 'PENDING_EVALUATION', 'all'].includes(statusFilter)) {
        params.minScore = minScoreFilter;
      }
      if (freshnessFilter !== 'all') params.freshness = freshnessFilter;
      params.status = statusFilter;

      const [dealsList, metricsData] = await Promise.all([
        api.listForeignDeals(params),
        api.foreignDealsMetrics().catch(() => null),
      ]);

      setDeals(Array.isArray(dealsList) ? dealsList : []);
      if (metricsData) {
        setMetrics({
          activeVerifiedDeals: metricsData.activeVerifiedDeals || 0,
          weeklyTarget: metricsData.weeklyTarget || null,
          pipelineValueUsd: metricsData.pipelineValueUsd || 0,
          tokenRunCostUsd: metricsData.tokenRunCostUsd || 0,
          unpricedCalls: metricsData.unpricedCalls || 0,
        });
      }
    } catch (err) {
      toast.error('Failed to load foreign deals: ' + err.message);
    } finally {
      setLoading(false);
    }
  }, [countryFilter, categoryFilter, platformFilter, minScoreFilter, freshnessFilter, statusFilter, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Open Detailed Dossier
  const handleOpenDossier = async (dealId) => {
    setSelectedDealId(dealId);
    setDossierLoading(true);
    setActiveDossierTab('overview');
    try {
      const deal = await api.getForeignDeal(dealId);
      setDossierDeal(deal);
    } catch (err) {
      toast.error('Could not load dossier: ' + err.message);
    } finally {
      setDossierLoading(false);
    }
  };

  useEffect(() => {
    if (dealParam) handleOpenDossier(dealParam);
    // Once per id in the address, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealParam]);

  // Re-score deal
  const handleRescore = async (dealId) => {
    setRescoringId(dealId);
    try {
      const r = await api.rescoreForeignDeal(dealId);
      toast.info(r?.explanation || 'Assessment returned. Inspect source verification.');
      await loadData();
    } catch (err) {
      toast.error('Rescore failed: ' + err.message);
    } finally {
      setRescoringId(null);
    }
  };

  // Copy Platform DM
  const handleCopyDirectMessage = async (deal) => {
    const text =
      deal.strategy?.outreachDirectMessage ||
      dossierDeal?.strategy?.outreach_direct_message ||
      deal.strategy?.outreach_direct_message;
    if (!text) {
      toast.info('No platform direct message generated for this deal yet.');
      return;
    }
    if (await copyText(text)) toast.success('Draft copied. Review legacy claims before sending.');
    else toast.error('Clipboard unavailable. Open the dossier, select the draft and copy it manually.');
  };

  // Copy Cold Email
  const handleCopyColdEmail = async (deal) => {
    const text =
      deal.strategy?.outreachColdEmail ||
      dossierDeal?.strategy?.outreach_cold_email ||
      deal.strategy?.outreach_cold_email;
    if (!text) {
      toast.info('No cold email strategy generated for this deal yet.');
      return;
    }
    if (await copyText(text)) toast.success('Draft copied. Review legacy claims before sending.');
    else toast.error('Clipboard unavailable. Open the dossier, select the draft and copy it manually.');
  };

  // Open Assign Dialog
  const handleOpenAssign = (deal) => {
    setAssignDeal(deal);
    const initialRep = app.currentUser?.id || app.users?.[0]?.id || '';
    setSelectedRepId(initialRep);
    setAssignNotes('');
  };

  // Confirm Assign
  const handleConfirmAssign = async () => {
    if (!assignDeal || !selectedRepId) return;
    setAssigning(true);
    try {
      const res = await api.assignForeignDeal(assignDeal.id, {
        repId: selectedRepId,
        notes: assignNotes,
      });
      toast.success(
        `Deal assigned to ${res.assignedRep || 'sales rep'} and pushed to CRM stage "To Do" atomically.`
      );
      setAssignDeal(null);
      if (selectedDealId === assignDeal.id) {
        setSelectedDealId(null);
      }
      await loadData();
    } catch (err) {
      toast.error('Assignment failed: ' + err.message);
    } finally {
      setAssigning(false);
    }
  };

  // Filter options derived from current deals list
  const countryOptions = useMemo(() => {
    const set = new Set();
    deals.forEach((d) => {
      if (d.country) set.add(d.country);
    });
    return [
      { value: 'all', label: 'All countries' },
      ...Array.from(set).sort().map((c) => ({ value: c, label: countryLabel(c) })),
    ];
  }, [deals]);

  const categoryOptions = useMemo(() => {
    const set = new Set();
    deals.forEach((d) => {
      if (d.serviceCategory) set.add(d.serviceCategory);
    });
    return [
      { value: 'all', label: 'All categories' },
      ...Array.from(set).sort().map((c) => ({ value: c, label: c })),
    ];
  }, [deals]);

  const repOptions = useMemo(() => {
    return (app.users || []).map((u) => ({
      value: u.id,
      label: `${u.name} (${u.role})`,
      hint: `${u.openLeads || 0} / ${u.open_lead_cap || 25} open leads`,
    }));
  }, [app.users]);

  return (
    <Page>
      <PageHeader
        title="Foreign Deals archive"
        description="Preserved historical candidates and assignments. Old estimates and pitches require independent review."
        actions={
          <Button variant="primary" icon={Search} to="/foreign-deals">
            Open Foreign Deals search
          </Button>
        }
      />

      {/* 1. Metrics Strip */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          icon={CheckCircle2}
          label="Source-verified candidates"
          value={metrics ? <CountUp value={metrics.activeVerifiedDeals} /> : <Skeleton className="h-8 w-16" />}
          badge={<Badge tone="good">Score ≥ 70</Badge>}
          note="Verified against their source in the last 24 hours"
        />

        <StatTile
          icon={Trophy}
          label="Weekly target"
          value={metrics ? <span className="text-base font-medium leading-8">{metrics.weeklyTarget || 'No target set'}</span> : <Skeleton className="h-8 w-40" />}
          note="The operating target, as configured on the server"
        />

        <StatTile
          icon={DollarSign}
          label="USD pipeline value"
          value={metrics ? <CountUp value={metrics.pipelineValueUsd} format={usdWhole} /> : <Skeleton className="h-8 w-24" />}
          note="Estimated contract sum of qualified and assigned deals"
        />

        <StatTile
          icon={Sparkles}
          label="Known AI cost"
          value={metrics ? usd(metrics.tokenRunCostUsd, 2) : <Skeleton className="h-8 w-20" />}
          note={metrics?.unpricedCalls ? `${metrics.unpricedCalls} calls unpriced` : 'Configured reference rates'}
        />
      </div>

      {/* 2. Filter Bar */}
      <Card className="mt-6 p-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              value={statusFilter}
              onChange={setStatusFilter}
              options={STATUS_OPTIONS.map((opt) => ({
                ...opt,
                count:
                  opt.value === 'all'
                    ? undefined
                    : opt.value === statusFilter
                    ? deals.length
                    : undefined,
              }))}
              label="Status queue filter"
            />

            <span className="tabular text-xs text-faint">
              Showing {deals.length} {deals.length === 1 ? 'candidate deal' : 'candidate deals'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Select
              size="sm"
              value={platformFilter}
              onChange={setPlatformFilter}
              options={PLATFORM_OPTIONS}
              aria-label="Filter by Platform Channel"
            />
            <Select
              size="sm"
              value={countryFilter}
              onChange={setCountryFilter}
              options={countryOptions}
              aria-label="Filter by Country"
            />
            <Select
              size="sm"
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={categoryOptions}
              aria-label="Filter by Service Category"
            />
            <Select
              size="sm"
              value={minScoreFilter}
              onChange={setMinScoreFilter}
              options={MIN_SCORE_OPTIONS}
              aria-label="Filter by Minimum Score"
            />
            <Select
              size="sm"
              value={freshnessFilter}
              onChange={setFreshnessFilter}
              options={FRESHNESS_OPTIONS}
              aria-label="Filter by Freshness"
            />
          </div>
        </div>
      </Card>

      {/* 3. Deals List */}
      <div className="mt-6">
        <h2 className="sr-only">Deal pipeline results</h2>
        {loading && !deals.length ? (
          <div className="flex flex-col gap-4">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-44" />
            ))}
          </div>
        ) : deals.length === 0 ? (
          <Card>
            <EmptyState
              icon={Globe}
              title="Nothing in the archive matches"
              action={
                <Button variant="primary" icon={Search} to="/foreign-deals">
                  Open Foreign Deals
                </Button>
              }
            >
              No archived opportunities match these filters. New ICP and intent searches run in Foreign Deals.
            </EmptyState>
          </Card>
        ) : (
          <div className="flex flex-col gap-4">
            {deals.map((deal) => {
              const src = sourceLabel(deal.sourcePlatform);
              const scoreTone = deal.dealScore >= 80 ? 'good' : deal.dealScore >= 70 ? 'info' : 'bad';
              const isAssigned = deal.status === 'ASSIGNED_TO_SALES';
              const isRejected = deal.status === 'REJECTED';
              const isPending = deal.status === 'PENDING_EVALUATION';

              return (
                <Card
                  key={deal.id}
                  className={cx(
                    'overflow-hidden transition-colors',
                    isAssigned && 'border-line-strong bg-raised/50',
                    isRejected && 'opacity-70'
                  )}
                >
                  <div className="p-4 sm:p-5">
                    {/* Header Row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <Badge
                          tone={scoreTone}
                          variant="soft"
                          className="mt-0.5 tabular font-semibold"
                        >
                          Score {deal.dealScore}/100
                        </Badge>

                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-semibold tracking-tight text-fg">
                            <a
                              href={deal.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group inline-flex items-center gap-1.5 hover:text-accent-fg hover:underline"
                            >
                              <span>{deal.projectTitle}</span>
                              <Icon
                                icon={ExternalLink}
                                className="text-faint transition-transform group-hover:translate-x-0.5"
                              />
                            </a>
                          </h3>

                          {/* Metadata row */}
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                            <span className="font-medium text-fg">{countryLabel(deal.country)}</span>
                            <span className="text-line-strong">·</span>
                            <Badge tone={src.tone} variant="outline" className="h-4.5 px-1.5">
                              {src.label}
                            </Badge>
                            <span className="text-line-strong">·</span>
                            <span className="text-faint">{timeAgo(deal.sourcePublishedAt)}</span>
                            <span className="text-line-strong">·</span>
                            <span className="font-medium text-fg">{formatBudget(deal)}</span>
                            {deal.serviceCategory ? (
                              <>
                                <span className="text-line-strong">·</span>
                                <span className="text-faint">{deal.serviceCategory}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* Status Badges on right */}
                      <div className="flex shrink-0 items-center gap-1.5">
                        {deal.authorHandle ? (
                          <Badge variant="outline" icon={User} className="text-faint">
                            {deal.authorHandle}
                          </Badge>
                        ) : null}
                        {deal.companyWebsite ? (
                          <a
                            href={deal.companyWebsite}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex"
                          >
                            <Badge variant="soft" tone="info" icon={Building2}>
                              {deal.companyName || 'Company Site'}
                              <Icon icon={ExternalLink} />
                            </Badge>
                          </a>
                        ) : null}
                        {isAssigned ? (
                          <Badge tone="good" icon={CheckCircle2}>
                            Assigned to Sales
                          </Badge>
                        ) : isRejected ? (
                          <Badge tone="bad" icon={CircleAlert}>
                            Rejected
                          </Badge>
                        ) : isPending ? (
                          <Badge tone="warn" icon={Clock}>
                            Needs verification
                          </Badge>
                        ) : (
                          <Badge tone="good">Qualified</Badge>
                        )}
                      </div>
                    </div>

                    {/* AI Positioning Moat or Rejection Reason */}
                    {deal.strategy?.positioningAngle ? (
                      <div className="mt-3 rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs font-semibold uppercase tracking-wider text-accent-fg">
                          AI Positioning Moat:
                        </span>
                        <p className="mt-0.5 text-sm leading-relaxed text-muted">
                          {deal.strategy.positioningAngle}
                        </p>
                      </div>
                    ) : isRejected && deal.rejectionReason ? (
                      <Callout tone="bad" className="mt-3">
                        <strong>Rejection Reason: </strong>
                        {deal.rejectionReason}
                      </Callout>
                    ) : deal.sanitizedDescription ? (
                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-faint">
                        {deal.sanitizedDescription}
                      </p>
                    ) : null}

                    {/* Action Buttons */}
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={rescoringId === deal.id}
                        onClick={() => handleRescore(deal.id)}
                      >
                        Re-score and verify
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Eye}
                        onClick={() => handleOpenDossier(deal.id)}
                      >
                        View dossier
                      </Button>

                      {deal.strategy?.outreachDirectMessage ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={MessageSquare}
                          onClick={() => handleCopyDirectMessage(deal)}
                        >
                          Copy direct message
                        </Button>
                      ) : null}

                      {deal.strategy?.outreachColdEmail ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Mail}
                          onClick={() => handleCopyColdEmail(deal)}
                        >
                          Copy cold email
                        </Button>
                      ) : null}

                      {deal.status === 'QUALIFIED' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          icon={UserCheck}
                          onClick={() => handleOpenAssign(deal)}
                        >
                          Assign to rep
                        </Button>
                      ) : null}

                      {isAssigned ? (
                        <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-good-fg">
                          <Icon icon={CheckCircle2} />
                          <span>Synced into active CRM pipeline (To Do)</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Detailed Dossier Sheet */}
      <Sheet
        open={Boolean(selectedDealId)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedDealId(null);
            setDossierDeal(null);
          }
        }}
        label="Opportunity Dossier"
        width="w-[min(880px,100vw)]"
      >
        <div className="flex h-full flex-col">
          {/* Sheet Header */}
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-6 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Overline>Opportunity Dossier</Overline>
                {dossierDeal?.deal_score != null ? (
                  <Badge
                    tone={
                      dossierDeal.deal_score >= 80
                        ? 'good'
                        : dossierDeal.deal_score >= 70
                        ? 'info'
                        : 'bad'
                    }
                    className="tabular"
                  >
                    Score {dossierDeal.deal_score}/100
                  </Badge>
                ) : null}
              </div>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-fg">
                {dossierDeal?.project_title || 'Deal Dossier'}
              </h2>
            </div>
            <IconButton
              icon={X}
              label="Close dossier"
              size="sm"
              tooltip={false}
              onClick={() => setSelectedDealId(null)}
            />
          </header>

          {/* Sheet Content */}
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {dossierLoading || !dossierDeal ? (
              <div className="flex flex-col gap-4">
                <Skeleton className="h-32" />
                <Skeleton className="h-44" />
                <Skeleton className="h-44" />
              </div>
            ) : (
              <Tabs
                value={activeDossierTab}
                onValueChange={setActiveDossierTab}
                tabs={DOSSIER_TABS}
              >
                {/* Tab 1: Rubric & Source Evidence */}
                <TabPanel value="overview" className="mt-4 flex flex-col gap-6">
                  {/* 100-Point Rubric Grid */}
                  <Card>
                    <CardHeader
                      title="100-Point Scoring Rubric Evaluation"
                      description="Evaluated across commercial intent, technical fit, budget, and accessibility."
                    />
                    <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Buying Intent (max 25)</span>
                        <div className="mt-1 text-lg font-semibold text-accent-fg">
                          {dossierDeal.score_breakdown?.buying_intent_score ?? '-'}/25
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.buying_intent_score || 0}
                          max={25}
                          tone="accent"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Tanz Corp Fit (max 20)</span>
                        <div className="mt-1 text-lg font-semibold text-good-fg">
                          {dossierDeal.score_breakdown?.service_fit_score ?? '-'}/20
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.service_fit_score || 0}
                          max={20}
                          tone="good"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Commercial (max 15)</span>
                        <div className="mt-1 text-lg font-semibold text-warn-fg">
                          {dossierDeal.score_breakdown?.budget_score ?? '-'}/15
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.budget_score || 0}
                          max={15}
                          tone="warn"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Freshness (max 15)</span>
                        <div className="mt-1 text-lg font-semibold text-fg">
                          {dossierDeal.score_breakdown?.freshness_score ?? '-'}/15
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.freshness_score || 0}
                          max={15}
                          tone="neutral"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Credibility (max 10)</span>
                        <div className="mt-1 text-lg font-semibold text-fg">
                          {dossierDeal.score_breakdown?.credibility_score ?? '-'}/10
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.credibility_score || 0}
                          max={10}
                          tone="neutral"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Accessibility (max 10)</span>
                        <div className="mt-1 text-lg font-semibold text-fg">
                          {dossierDeal.score_breakdown?.accessibility_score ?? '-'}/10
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.accessibility_score || 0}
                          max={10}
                          tone="neutral"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-panel p-3">
                        <span className="text-2xs text-faint">Feasibility & Moat (max 5)</span>
                        <div className="mt-1 text-lg font-semibold text-fg">
                          {dossierDeal.score_breakdown?.feasibility_score ?? '-'}/5
                        </div>
                        <Meter
                          value={dossierDeal.score_breakdown?.feasibility_score || 0}
                          max={5}
                          tone="neutral"
                          className="mt-2"
                        />
                      </div>

                      <div className="rounded-md border border-line bg-raised p-3">
                        <span className="text-2xs font-medium text-muted">Total Deal Score</span>
                        <div
                          className={cx(
                            'mt-1 text-xl font-bold',
                            dossierDeal.deal_score >= 70 ? 'text-good-fg' : 'text-bad-fg'
                          )}
                        >
                          {dossierDeal.deal_score}/100
                        </div>
                        <Meter
                          value={dossierDeal.deal_score || 0}
                          max={100}
                          tone={dossierDeal.deal_score >= 70 ? 'good' : 'bad'}
                          className="mt-2"
                        />
                      </div>
                    </div>
                  </Card>

                  {/* Facts vs Inferred Estimates */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Card>
                      <CardHeader title="Source metadata" />
                      <div className="p-4 pt-2">
                        <KV>
                          <KVRow label="Platform">
                            <Badge tone="info">{dossierDeal.source_platform}</Badge>
                          </KVRow>
                          <KVRow label="Origin Link">
                            <a
                              href={dossierDeal.source_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-accent-fg hover:underline"
                            >
                              <span>Open listing</span>
                              <Icon icon={ExternalLink} />
                            </a>
                          </KVRow>
                          <KVRow label="Poster">
                            {dossierDeal.author_handle || dossierDeal.client_name || 'Anonymous Poster'}
                          </KVRow>
                          {dossierDeal.company_website ? (
                            <KVRow label="Website">
                              <a
                                href={dossierDeal.company_website}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-accent-fg hover:underline"
                              >
                                <span>{dossierDeal.company_website}</span>
                                <Icon icon={ExternalLink} />
                              </a>
                            </KVRow>
                          ) : null}
                          <KVRow label="Country">{countryLabel(dossierDeal.country)}</KVRow>
                          <KVRow label="Stated Budget">
                            {dossierDeal.is_budget_disclosed && dossierDeal.disclosed_budget
                              ? `${dossierDeal.currency || 'USD'} ${Number(dossierDeal.disclosed_budget).toLocaleString()} (Fixed)`
                              : 'Undisclosed / Hourly Listing'}
                          </KVRow>
                          <KVRow label="Published">
                            {dateTime(dossierDeal.source_published_at || dossierDeal.created_at)}
                          </KVRow>
                          {dossierDeal.content_hash ? (
                            <KVRow label="Content Hash">
                              <span className="font-mono text-2xs text-faint break-all">
                                {dossierDeal.content_hash}
                              </span>
                            </KVRow>
                          ) : null}
                        </KV>
                      </div>
                    </Card>

                    <Card>
                      <CardHeader title="Inferred Estimates (Stage 1 LLM)" />
                      <div className="p-4 pt-2">
                        <KV>
                          <KVRow label="Estimated Scope">
                            {dossierDeal.estimated_budget_min || dossierDeal.estimated_budget_max ? (
                              <span className="tabular">
                                {dossierDeal.currency || 'USD'}{' '}
                                {[dossierDeal.estimated_budget_min, dossierDeal.estimated_budget_max]
                                  .filter(Boolean)
                                  .map((n) => Number(n).toLocaleString())
                                  .join(' – ')}
                              </span>
                            ) : (
                              <span className="text-faint">Not estimated</span>
                            )}
                          </KVRow>
                          <KVRow label="Target Category">
                            {dossierDeal.service_category ? <Badge variant="outline">{dossierDeal.service_category}</Badge> : <span className="text-faint">Not classified</span>}
                          </KVRow>
                          <KVRow label="Client Intent">
                            <span className="text-muted">
                              {dossierDeal.score_breakdown?.__research?.summary || 'Not independently verified'}
                            </span>
                          </KVRow>
                          <KVRow label="Status">
                            <Badge
                              tone={
                                dossierDeal.status === 'QUALIFIED'
                                  ? 'good'
                                  : dossierDeal.status === 'ASSIGNED_TO_SALES'
                                  ? 'info'
                                  : 'bad'
                              }
                            >
                              {dossierDeal.status}
                            </Badge>
                          </KVRow>
                          {dossierDeal.luna_execution_trace ? (
                            <KVRow label="Luna Verification">
                              <Badge tone="good" icon={ShieldCheck}>
                                Enriched by Luna Agent
                              </Badge>
                            </KVRow>
                          ) : null}
                        </KV>
                      </div>
                    </Card>
                  </div>

                  {/* Source Verification links */}
                  {dossierDeal.score_breakdown?.__research ? (
                    <Card>
                      <CardHeader title="Source verification" />
                      <div className="p-4 pt-2">
                        <p className="text-sm leading-relaxed text-muted">
                          {dossierDeal.score_breakdown.__research.summary}
                        </p>
                        {(dossierDeal.score_breakdown.__research.sources || []).length > 0 ? (
                          <div className="mt-3 flex flex-col gap-1.5">
                            {dossierDeal.score_breakdown.__research.sources.map((source, i) => (
                              <a
                                key={i}
                                href={source.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs text-accent-fg hover:underline"
                              >
                                <Icon icon={ExternalLink} />
                                <span>{source.title || source.uri}</span>
                              </a>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </Card>
                  ) : null}

                  {/* Raw Requirement Body */}
                  <Card>
                    <CardHeader title="Requirement Specification" />
                    <div className="p-4 pt-2">
                      <pre className="max-h-60 overflow-y-auto rounded-md bg-wash p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap">
                        {dossierDeal.sanitized_description || dossierDeal.raw_requirement}
                      </pre>
                    </div>
                  </Card>
                </TabPanel>

                {/* Tab 2: Commercial Strategy & Pitch Assets */}
                <TabPanel value="strategy" className="mt-4 flex flex-col gap-6">
                  {dossierDeal.strategy ? (
                    <>
                      <Card>
                        <CardHeader title="Architectural Moat & Positioning" />
                        <div className="flex flex-col gap-4 p-4 pt-2">
                          <Callout tone="accent" title="Positioning Angle:">
                            {dossierDeal.strategy.positioning_angle}
                          </Callout>

                          {dossierDeal.strategy.recommended_tech_stack ? (
                            <div>
                              <span className="text-xs font-medium text-muted">
                                Recommended Modern Tech Stack
                              </span>
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {(Array.isArray(dossierDeal.strategy.recommended_tech_stack)
                                  ? dossierDeal.strategy.recommended_tech_stack
                                  : []
                                ).map((tech, i) => (
                                  <Badge key={i} tone="info" variant="soft">
                                    {tech}
                                  </Badge>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          <div className="grid grid-cols-2 gap-4 border-t border-line pt-3">
                            <div>
                              <span className="text-xs text-faint">Proposed Quotation</span>
                              <div className="text-sm font-semibold text-fg">
                                {dossierDeal.strategy.recommended_price_quote || 'TBD'}
                              </div>
                            </div>
                            <div>
                              <span className="text-xs text-faint">Suggested Timeline</span>
                              <div className="text-sm font-semibold text-fg">
                                {dossierDeal.strategy.suggested_timeline || 'TBD'}
                              </div>
                            </div>
                          </div>
                        </div>
                      </Card>

                      {/* Direct Message (DM) */}
                      <Card>
                        <CardHeader
                          title="Tailored Direct Message"
                          description="Platform-specific direct message for Twitter DM, LinkedIn InMail, or Reddit PM."
                          actions={
                            <Button
                              size="sm"
                              variant="primary"
                              icon={Copy}
                              onClick={() => handleCopyDirectMessage(dossierDeal)}
                            >
                              Copy DM
                            </Button>
                          }
                        />
                        <div className="p-4 pt-2">
                          <div className="rounded-md border border-accent/20 bg-accent-soft p-3 text-sm leading-relaxed text-fg">
                            {dossierDeal.strategy.outreach_direct_message ||
                              `Hey ${dossierDeal.author_handle || 'there'}, saw your post regarding "${(dossierDeal.project_title || '').slice(0, 50)}". Tanz Corp builds production systems in this exact space. Can share two relevant live implementations if useful.`}
                          </div>
                        </div>
                      </Card>

                      {/* Cold Email */}
                      <Card>
                        <CardHeader
                          title="High-Converting Cold Outreach Email"
                          description="Structured multi-paragraph cold email pitch tailored to the requirement."
                          actions={
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={Copy}
                              onClick={() => handleCopyColdEmail(dossierDeal)}
                            >
                              Copy Email
                            </Button>
                          }
                        />
                        <div className="p-4 pt-2">
                          <div className="rounded-md bg-wash p-3 text-sm leading-relaxed text-fg whitespace-pre-wrap">
                            {dossierDeal.strategy.outreach_cold_email || 'No email draft generated.'}
                          </div>
                        </div>
                      </Card>

                      {/* Proposal Cover */}
                      {dossierDeal.strategy.outreach_proposal_cover ? (
                        <Card>
                          <CardHeader
                            title="Proposal Cover Letter"
                            actions={
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={Copy}
                                onClick={async () => {
                                  if (await copyText(dossierDeal.strategy.outreach_proposal_cover)) {
                                    toast.success('Proposal cover letter copied to clipboard.');
                                  }
                                }}
                              >
                                Copy Cover
                              </Button>
                            }
                          />
                          <div className="p-4 pt-2">
                            <div className="rounded-md bg-wash p-3 text-sm leading-relaxed text-fg whitespace-pre-wrap">
                              {dossierDeal.strategy.outreach_proposal_cover}
                            </div>
                          </div>
                        </Card>
                      ) : null}

                      {/* Identified Objections & Battlecards */}
                      {(dossierDeal.strategy.identified_objections || []).length > 0 ? (
                        <Card>
                          <CardHeader title="Identified Objections & Battlecards" />
                          <div className="p-4 pt-2">
                            <ul className="flex flex-col gap-2">
                              {(Array.isArray(dossierDeal.strategy.identified_objections)
                                ? dossierDeal.strategy.identified_objections
                                : []
                              ).map((obj, i) => (
                                <li key={i} className="flex items-start gap-2 text-sm text-muted">
                                  <span className="mt-1 size-1.5 shrink-0 rounded-full bg-accent" />
                                  <span>{obj}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </Card>
                      ) : null}
                    </>
                  ) : (
                    <EmptyState compact title="No strategy assets generated">
                      Commercial strategy and proposal drafts have not been generated for this deal yet.
                    </EmptyState>
                  )}
                </TabPanel>

                {/* Tab 3: Token Audit Logs */}
                <TabPanel value="audit" className="mt-4 flex flex-col gap-4">
                  <Card>
                    <CardHeader
                      title="LLM Token Usage & API Costs"
                      description="Per-stage token audit logs and estimated costs for intelligence evaluation."
                    />
                    <div className="p-4 pt-2">
                      <Table label="Token audit logs table" maxHeight="max-h-72">
                        <thead>
                          <tr>
                            <Th>Stage</Th>
                            <Th>Model</Th>
                            <Th align="right">Prompt</Th>
                            <Th align="right">Completion</Th>
                            <Th align="right">Est. Cost (USD)</Th>
                            <Th align="right">Timestamp</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {(!dossierDeal.audit_logs || dossierDeal.audit_logs.length === 0) ? (
                            <TableEmpty colSpan={6}>No audit logs found for this deal.</TableEmpty>
                          ) : (
                            dossierDeal.audit_logs.map((log) => (
                              <Tr key={log.id}>
                                <Td>
                                  <Badge tone="info">{log.execution_stage}</Badge>
                                </Td>
                                <Td>
                                  <span className="font-mono text-xs text-faint">
                                    {log.model_invoked}
                                  </span>
                                </Td>
                                <Td numeric>{log.prompt_tokens}</Td>
                                <Td numeric>{log.completion_tokens}</Td>
                                <Td numeric>
                                  <span className="tabular font-medium text-good-fg">
                                    {log.estimated_cost_usd == null
                                      ? 'Unpriced'
                                      : `$${Number(log.estimated_cost_usd).toFixed(5)}`}
                                  </span>
                                </Td>
                                <Td numeric>
                                  <span className="tabular text-xs text-muted">
                                    {shortDate(log.created_at)}
                                  </span>
                                </Td>
                              </Tr>
                            ))
                          )}
                        </tbody>
                      </Table>
                    </div>
                  </Card>
                </TabPanel>
              </Tabs>
            )}
          </div>

          {/* Sheet Footer */}
          <footer className="flex shrink-0 items-center justify-between border-t border-line px-6 py-3">
            <div>
              {dossierDeal?.status === 'QUALIFIED' ? (
                <Button
                  variant="primary"
                  icon={UserCheck}
                  onClick={() => {
                    handleOpenAssign(dossierDeal);
                  }}
                >
                  Assign to Rep → Push to CRM
                </Button>
              ) : null}
            </div>
            <Button variant="secondary" onClick={() => setSelectedDealId(null)}>
              Close
            </Button>
          </footer>
        </div>
      </Sheet>

      {/* 5. Rep Assignment Dialog */}
      <Dialog
        open={Boolean(assignDeal)}
        onOpenChange={(open) => {
          if (!open) setAssignDeal(null);
        }}
        title="Assign Deal to Sales Rep"
        description="Pushes opportunity atomically to active CRM pipeline stage To Do."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssignDeal(null)} disabled={assigning}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={assigning}
              disabled={assigning || !selectedRepId}
              onClick={handleConfirmAssign}
            >
              Confirm Assignment & Push to CRM
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Callout tone="info" title="Atomic CRM Sync:">
            This will atomically update <strong>{assignDeal?.projectTitle || assignDeal?.project_title}</strong> to{' '}
            <code>ASSIGNED_TO_SALES</code> and create an active lead in pipeline stage{' '}
            <strong>To Do</strong>.
          </Callout>

          <Field label="Sales Representative" required>
            <Select
              value={selectedRepId}
              onChange={setSelectedRepId}
              options={repOptions}
              placeholder="Select representative"
            />
          </Field>

          <Field label="Assignment Notes (Optional)">
            <Textarea
              value={assignNotes}
              onChange={(e) => setAssignNotes(e.target.value)}
              placeholder="e.g. Prioritize immediate DM outreach regarding Next.js MVP and WebSocket state sync..."
              rows={3}
            />
          </Field>
        </div>
      </Dialog>
    </Page>
  );
}
