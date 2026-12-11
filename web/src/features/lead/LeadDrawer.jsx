import React, { useEffect, useRef, useState } from 'react';
import {
  AtSign, CalendarClock, ChartNoAxesColumn, ExternalLink, FileSearch, Globe, History, ListChecks, MapPin, MessageCircle, MessageSquareText,
  Phone, ShieldAlert, Smartphone, Sparkles, Star, X,
} from 'lucide-react';
import api from '../../api.js';
import { useApp } from '../../app/context.js';
import { cx } from '../../lib/cx.js';
import { ASSIGN_FLOOR, TIER_MEANING, confidenceTone, dealBand, tierTone } from '../../lib/bands.js';
import { initials, isOverdue, priceBand, shortDate } from '../../lib/format.js';
import { Icon } from '../../ui/Icon.jsx';
import { Avatar } from '../../ui/Avatar.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button, IconButton } from '../../ui/Button.jsx';
import { Meter, ScoreRing } from '../../ui/Figures.jsx';
import { Select } from '../../ui/Select.jsx';
import { Sheet, SheetClose } from '../../ui/Sheet.jsx';
import { Callout, Skeleton } from '../../ui/Surface.jsx';
import { TabPanel, Tabs } from '../../ui/Tabs.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { HoverCard, Tooltip } from '../../ui/Tooltip.jsx';
import { AppBanner, Candidates, ExclusionBanner, LookupButton, VerifyBanner, describeApp, describeMaps, describeSocial } from './banners.jsx';
import { Point } from './ai.jsx';
import BriefTab from './BriefTab.jsx';
import ResearchTab from './ResearchTab.jsx';
import MessageTab from './MessageTab.jsx';
import ActivityTab from './ActivityTab.jsx';
import ScoreTab, { OpportunityBar, OpportunityLegend } from './ScoreTab.jsx';
import DetailsTab from './DetailsTab.jsx';

const TABS = [
  { value: 'brief', label: 'Brief', icon: Sparkles },
  { value: 'research', label: 'Research', icon: FileSearch },
  { value: 'message', label: 'Message', icon: MessageSquareText },
  { value: 'activity', label: 'Activity', icon: History },
  { value: 'score', label: 'Score', icon: ChartNoAxesColumn },
  { value: 'details', label: 'Details', icon: ListChecks },
];

const STATE_TONE = { qualified: 'good', rejected: 'bad' };

/**
 * One of the three numbers, as a ring with what it means beside it. Hovering
 * or focusing shows the breakdown; clicking opens the Score tab, where the
 * same breakdown lives in full.
 */
function ScoreCard({ title, value, suffix, tone, headline, sub, subTone, detail, onOpen }) {
  return (
    <HoverCard content={detail}>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 items-center gap-3 rounded-lg border border-line bg-panel p-3 text-left transition-colors duration-150 hover:border-line-strong hover:bg-raised"
      >
        <ScoreRing value={value} suffix={suffix} tone={tone} label={title} />
        <span className="min-w-0 flex-1">
          <span className="block text-2xs font-medium uppercase tracking-wider text-faint">{title}</span>
          <span className="mt-0.5 block truncate text-base font-semibold capitalize tracking-tight text-fg">{headline}</span>
          <span className={cx('block text-xs leading-snug', subTone === 'bad' ? 'text-bad-fg' : 'text-muted')}>{sub}</span>
        </span>
      </button>
    </HoverCard>
  );
}

function OpportunityDetail({ lead }) {
  const b = lead.score_breakdown;
  if (!b || !b.demand) return <p className="text-muted">No score breakdown is stored for this lead yet.</p>;
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <strong className="flex-1 font-semibold">Is it worth selling to</strong>
        <span className="tabular font-semibold">{b.total ?? lead.score}</span>
        <span className="text-xs text-muted">/ 100</span>
      </div>
      <OpportunityBar breakdown={b} className="mt-2.5" />
      <OpportunityLegend breakdown={b} className="mt-2 flex-col gap-y-1" />
      <p className="mt-2.5 text-xs text-muted">Every signal is in the Score tab.</p>
    </div>
  );
}

function ConfidenceDetail({ lead }) {
  const c = lead.confidence_breakdown || {};
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <strong className="flex-1 font-semibold">Do we actually know that</strong>
        <span className="tabular font-semibold">{lead.confidence}%</span>
      </div>
      <Meter value={lead.confidence} max={100} tone={confidenceTone(lead.confidenceLevel)} label="Data confidence" className="mt-2.5" />
      {(c.signals || []).length > 0 ? (
        <ul className="mt-2.5 flex flex-col gap-1">
          {c.signals.slice(0, 5).map((s, i) => (
            <li key={i} className="flex gap-2 text-xs">
              <span className="tabular w-7 shrink-0 text-right font-semibold text-good-fg">+{s.points}</span>
              <span className="text-fg">{s.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {(c.missing || []).length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1 border-t border-line pt-2">
          {c.missing.slice(0, 4).map((m, i) => (
            <li key={i} className="flex gap-2 text-xs">
              <span className="tabular w-7 shrink-0 text-right text-muted">{m.worth ? '+' + m.worth : ''}</span>
              <span className="text-muted">{m.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2.5 text-xs text-muted">Under {ASSIGN_FLOOR}% a lead cannot be assigned to a rep.</p>
    </div>
  );
}

function DealDetail({ deal }) {
  if (!deal) return <p className="text-muted">Not ranked yet. Deal readiness needs a score breakdown.</p>;
  const band = dealBand(deal, deal.score);
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <strong className="flex-1 font-semibold">Can a big deal close this week</strong>
        <span className="tabular font-semibold">{deal.score}</span>
        <span className="text-xs text-muted">/ 100</span>
      </div>
      <ul className="mt-2.5 flex flex-col gap-2">
        {[
          ['Deal size', deal.size, 40],
          ['Visible pain', deal.pain, 35],
          ['Reachable owner', deal.reach, 25],
        ].map(([label, pts, max]) => (
          <li key={label}>
            <div className="flex items-baseline gap-2 text-xs">
              <span className="flex-1 text-fg">{label}</span>
              <span className="tabular font-semibold">{pts ?? 0}</span>
              <span className="tabular text-muted">/ {max}</span>
            </div>
            <Meter value={pts ?? 0} max={max} tone={band} label={label} className="mt-1" />
          </li>
        ))}
      </ul>
      {(deal.reasons || []).length > 0 ? (
        <ul className="mt-2.5 flex flex-col gap-0.5">
          {deal.reasons.slice(0, 4).map((r, i) => (
            <Point key={i} tone="good">
              <span className="text-xs">{r}</span>
            </Point>
          ))}
        </ul>
      ) : null}
      {(deal.blockers || []).map((b, i) => (
        <p key={i} className="mt-1.5 text-xs text-bad-fg">
          Held back: {b}
        </p>
      ))}
      <p className="mt-2.5 text-xs text-muted">Ranks the hot list only - it never qualifies a lead.</p>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-5" aria-busy="true" aria-label="Loading lead">
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 rounded-lg" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-3.5 w-80" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Skeleton className="h-[102px]" />
        <Skeleton className="h-[102px]" />
        <Skeleton className="h-[102px]" />
      </div>
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

/**
 * Everything about one business: what it scores and why, what to say, what the
 * web says, what has happened so far, and the facts on file.
 *
 * Opportunity, confidence and deal readiness are three separate numbers and are
 * shown as three. One says "worth selling to", one says "and we actually know
 * that", one says "and it can close this week" - they are never averaged.
 */
export default function LeadDrawer({ leadId, open = true, onClose, onChanged }) {
  const app = useApp();
  const toast = useToast();
  const [lead, setLead] = useState(null);
  const [tab, setTab] = useState('brief');
  const tabsRef = useRef(null);

  const load = async () => {
    try {
      setLead(await api.getLead(leadId));
    } catch (e) {
      toast.error(e);
      onClose();
    }
  };

  useEffect(() => {
    setLead(null);
    setTab('brief');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  const refresh = async () => {
    await load();
    onChanged?.();
  };

  const openScore = () => {
    setTab('score');
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  // Not "is it flagged" but "where is it in the discovery pipeline". A lead
  // that has not reached 'qualified' cannot be sold to, whatever it scores.
  const needsWork = lead ? lead.discovery_status !== 'qualified' : false;
  const stage = lead?.stage ? app.stages.find((s) => s.id === lead.stage) : null;
  const overdue = lead && stage && !stage.terminal && isOverdue(lead.next_due_at);
  const belowFloor = lead && lead.confidence != null && Number(lead.confidence) < ASSIGN_FLOOR;
  const showPitch = lead && !lead.exclusionLabel && lead.discovery_status !== 'rejected';

  const assign = async (userId) => {
    try {
      if (userId) {
        await api.assignLeads({ ids: [lead.id], userId });
        toast.success('Assigned.');
      } else {
        await api.patchLead(lead.id, { assigned_to: null });
        toast.info('Unassigned.');
      }
      await refresh();
    } catch (err) {
      // The guards are the product working: under 60% confidence, or past a rep's cap, the server says no and why.
      toast.error(err);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} label={lead ? lead.name : 'Lead'}>
      {!lead ? (
        <>
          <div className="flex h-(--topbar-h) shrink-0 items-center justify-end border-b border-line px-4">
            <SheetClose asChild>
              <IconButton icon={X} label="Close" size="sm" tooltip={false} />
            </SheetClose>
          </div>
          <DrawerSkeleton />
        </>
      ) : (
        <>
          {/* identity: stays put while everything below scrolls */}
          <header className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-raised text-sm font-semibold tracking-tight text-fg" aria-hidden="true">
              {initials(lead.name)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-lg font-semibold tracking-tight text-fg">{lead.name}</h2>
                <Tooltip content={lead.discoveryMeta?.note}>
                  <Badge tone={STATE_TONE[lead.discovery_status] || 'warn'} dot tabIndex={0}>
                    {lead.discoveryMeta?.label || lead.discovery_status}
                  </Badge>
                </Tooltip>
                {stage ? <Badge tone={stage.id === 'success' ? 'won' : stage.id === 'failed' ? 'lost' : 'accent'}>{stage.label}</Badge> : null}
              </div>
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
                <span className="truncate">{lead.category}</span>
                {lead.locality ? <span className="truncate">· {lead.locality}</span> : null}
                {lead.review_count != null ? <span className="tabular">· {Number(lead.review_count).toLocaleString()} reviews</span> : null}
                {lead.rating != null ? (
                  <span className="tabular inline-flex items-center gap-1">
                    · {lead.rating}
                    <Icon icon={Star} className="text-warn-fg" label="stars" />
                  </span>
                ) : null}
                {lead.assignee_name ? <span className="truncate">· {lead.assignee_name}</span> : null}
              </div>
            </div>
            <SheetClose asChild>
              <IconButton icon={X} label="Close" tooltip={false} />
            </SheetClose>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-3 px-5 pb-4 pt-4">
              {/* Three numbers, never averaged. */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <ScoreCard
                  title="Opportunity"
                  value={lead.score}
                  tone={tierTone(lead.tier)}
                  headline={lead.tier ? 'Tier ' + lead.tier : 'Not scored'}
                  sub={TIER_MEANING[lead.tier] || 'Is it worth selling to'}
                  detail={<OpportunityDetail lead={lead} />}
                  onOpen={openScore}
                />
                <ScoreCard
                  title="Confidence"
                  value={lead.confidence}
                  suffix="%"
                  tone={confidenceTone(lead.confidenceLevel)}
                  headline={lead.confidenceLevel || 'Unknown'}
                  sub={belowFloor ? 'Under ' + ASSIGN_FLOOR + '% - cannot be assigned' : 'Evidenced, not assumed'}
                  subTone={belowFloor ? 'bad' : undefined}
                  detail={<ConfidenceDetail lead={lead} />}
                  onOpen={openScore}
                />
                <ScoreCard
                  title="Deal readiness"
                  value={lead.deal ? lead.deal.score : lead.deal_score}
                  tone={lead.deal || lead.deal_score ? dealBand(lead.deal, lead.deal_score) : 'cold'}
                  headline={lead.deal || lead.deal_score ? dealBand(lead.deal, lead.deal_score) : 'Not ranked'}
                  sub="Can it close this week"
                  detail={<DealDetail deal={lead.deal} />}
                  onOpen={openScore}
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {lead.package && showPitch ? (
                  <div className="flex min-w-0 items-baseline gap-2 text-sm">
                    <span className="text-2xs font-medium uppercase tracking-wider text-faint">Pitch</span>
                    <span className="truncate font-medium text-fg">{lead.package.name}</span>
                    <span className="tabular text-muted">{priceBand(lead.package, ' a month')}</span>
                  </div>
                ) : null}
                {stage && !stage.terminal && lead.next_due_at ? (
                  <div className={cx('flex items-center gap-1.5 text-sm', overdue ? 'text-bad-fg' : 'text-muted')}>
                    <Icon icon={CalendarClock} />
                    {overdue ? 'Overdue since ' : 'Next step due '}
                    {shortDate(lead.next_due_at)}
                  </div>
                ) : null}
                <span className="flex-1" />
                {/* Assignment lives here because a lead leaves the review queue the
                    moment it is approved. Without this an unassigned lead on the
                    board had no way of ever being given to anybody. */}
                {lead.status === 'approved' ? (
                  <div className="flex items-center gap-2">
                    <span className="text-2xs font-medium uppercase tracking-wider text-faint">Owner</span>
                    <Avatar name={lead.assignee_name} title={false} />
                    <Select
                      aria-label="Owner"
                      size="sm"
                      className="w-44"
                      align="end"
                      value={lead.assigned_to || ''}
                      onChange={assign}
                      options={[
                        { value: '', label: 'Unassigned' },
                        ...app.users.filter((u) => u.active !== false).map((u) => ({ value: u.id, label: u.name, hint: String(u.role || '').replace(/_/g, ' ') })),
                      ]}
                    />
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {lead.links?.tel ? (
                  <Button size="sm" variant="primary" icon={Phone} href={lead.links.tel}>
                    Call
                  </Button>
                ) : null}
                {lead.links?.whatsapp ? (
                  <Button size="sm" icon={MessageCircle} href={lead.links.whatsapp} target="_blank" rel="noreferrer">
                    WhatsApp
                  </Button>
                ) : null}
                {lead.maps_url ? (
                  <Button size="sm" variant="ghost" icon={MapPin} href={lead.maps_url} target="_blank" rel="noreferrer">
                    Maps
                  </Button>
                ) : null}
                {lead.website ? (
                  <Button size="sm" variant="ghost" icon={ExternalLink} href={lead.website} target="_blank" rel="noreferrer">
                    Site
                  </Button>
                ) : null}
                <span className="flex-1" />
                {app.modes.mapsLookup ? (
                  <LookupButton label="Google Maps lookup" icon={MapPin} run={() => api.enrichMaps(lead.id)} onDone={refresh} describe={describeMaps} />
                ) : null}
                {app.modes.socialLookup ? (
                  <LookupButton
                    label={app.modes.instagramLookup && lead.ig_handle ? 'Instagram stats' : 'Find social presence'}
                    icon={AtSign}
                    run={() => api.enrichSocial(lead.id)}
                    onDone={refresh}
                    describe={describeSocial}
                  />
                ) : null}
                {app.modes.appCheck && (lead.app || (app.modes.appPitchCategories || []).includes(lead.normalized_category)) ? (
                  <LookupButton
                    label={lead.app ? 'Check app again' : 'Check for an app'}
                    icon={Smartphone}
                    run={() => api.appCheck(lead.id)}
                    onDone={refresh}
                    describe={describeApp}
                  />
                ) : null}
              </div>

              {lead.phone && !lead.phone_normalized ? (
                <p className="flex items-start gap-1.5 text-sm text-bad-fg">
                  <Icon icon={ShieldAlert} className="mt-0.5" />
                  The phone on file ({lead.phone}) cannot be dialled as written - it is probably missing an area code.
                </p>
              ) : null}

              {lead.suppressed ? (
                <Callout tone="bad" icon={ShieldAlert}>
                  On the do-not-contact list. Do not call or message this business.
                </Callout>
              ) : null}
              {lead.pitch && showPitch ? (
                <Callout tone="good" icon={Globe} title="Open with:">
                  {lead.pitch}
                </Callout>
              ) : null}
              {lead.app && !lead.exclusionLabel ? <AppBanner lead={lead} onDone={refresh} /> : null}
              {lead.exclusionLabel ? <ExclusionBanner lead={lead} onDone={refresh} /> : null}
              {Object.keys(lead.candidates || {}).length > 0 ? <Candidates lead={lead} onDone={refresh} /> : null}
              {needsWork ? <VerifyBanner lead={lead} onDone={refresh} /> : null}
            </div>

            <div ref={tabsRef} className="scroll-mt-0">
              <Tabs value={tab} onValueChange={setTab} tabs={TABS} listClassName="sticky top-0 z-[2] bg-bg px-5">
                <div className="px-5 pb-10 pt-4">
                  <TabPanel value="brief">
                    <BriefTab lead={lead} disabled={needsWork} />
                  </TabPanel>
                  <TabPanel value="research">
                    <ResearchTab lead={lead} onChanged={refresh} />
                  </TabPanel>
                  <TabPanel value="message">
                    <MessageTab lead={lead} disabled={needsWork} />
                  </TabPanel>
                  <TabPanel value="activity">
                    <ActivityTab lead={lead} onChanged={refresh} />
                  </TabPanel>
                  <TabPanel value="score">
                    <ScoreTab breakdown={lead.score_breakdown} lead={lead} />
                  </TabPanel>
                  <TabPanel value="details">
                    <DetailsTab lead={lead} onChanged={refresh} />
                  </TabPanel>
                </div>
              </Tabs>
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}
