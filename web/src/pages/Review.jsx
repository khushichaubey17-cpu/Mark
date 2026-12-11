import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowRight, AtSign, Ban, Check, Compass, Download, ExternalLink, Eye, FileText, MapPin, PanelRightOpen, Radar, RefreshCw, SearchCheck, Smartphone, UserPlus, X, Zap,
} from 'lucide-react';
import api from '../api.js';
import { useApp, useLeads, useLeadsChanged, useShell } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { useHotkeys } from '../lib/hooks.js';
import { APP_FILTERS, APP_FILTER_VALUES, QUEUES, QUEUE_KEYS, queueParams } from '../lib/queues.js';
import { confidenceTone, tierTone } from '../lib/bands.js';
import { dateTime, money, priceBand, usdWhole } from '../lib/format.js';
import { Icon } from '../ui/Icon.jsx';
import { Badge, Chip, Kbd } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { Checkbox } from '../ui/Field.jsx';
import { ScoreChip } from '../ui/Figures.jsx';
import { Select } from '../ui/Select.jsx';
import { Callout, Card, EmptyState, InfoTip, Page, Skeleton } from '../ui/Surface.jsx';
import { SegmentedControl } from '../ui/Tabs.jsx';
import { useToast } from '../ui/Toast.jsx';
import { Explain, Tooltip } from '../ui/Tooltip.jsx';
import FilterBar, { FILTER_KEYS } from '../features/review/FilterBar.jsx';
import { DealChip, KnownBadges, ValueTier } from '../features/lead/pips.jsx';

const FastVerify = lazy(() => import('../features/review/FastVerify.jsx'));
const AccountDossier = lazy(() => import('../features/review/AccountDossier.jsx'));

/** Rows drawn from the first response; the rest of the 400-row page follows. */
const FIRST_PAGE = 60;

// Every flexible column may shrink (its text truncates), so a row never runs past the table's edge.
// Below xl the "Known" column folds away and the quick action with it; Open is always there.
const GRID =
  'grid grid-cols-[32px_48px_56px_64px_minmax(0,1.6fr)_minmax(0,1fr)_88px] ' +
  'xl:grid-cols-[36px_52px_60px_72px_minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.4fr)_196px] items-center gap-x-3';
const KNOWN_COL = 'hidden min-w-0 xl:block';

const EMPTY = {
  hot: {
    title: 'Nothing ready to close yet',
    text: 'Look up Google reviews for the "Needs data" queue, or sweep a high-value category - leads land here once they have a phone, real demand and a visible gap.',
    to: '/review?queue=enrich',
    cta: 'Open Needs data',
  },
  enrich: { title: 'No leads waiting on data', text: 'Run a sweep in Discovery.', to: '/discovery', cta: 'Go to Discovery' },
  confirm: { title: 'Nothing unconfirmed', text: 'This only fills up if you run AI discovery.' },
  review: {
    title: 'Nothing qualified is waiting',
    text: 'Work the "Needs data" queue to push leads through.',
    to: '/review?queue=enrich',
    cta: 'Open Needs data',
  },
  rejected: { title: 'Nothing rejected yet', text: 'Disqualified leads, and ones confirmed not to exist, are kept here with the reason.' },
};

/** The App pitch queue's pitch column: the line to open with, or what still needs a look. */
function AppPitchCell({ app }) {
  if (!app) return <span className="text-faint">Not checked yet</span>;
  const link = (app.possible || [])[0] || (app.apps || [])[0];
  return (
    <>
      <div className="text-fg">{app.line || app.summary || app.label}</div>
      {app.line && app.summary ? <div className="text-xs text-muted">{app.summary}</div> : null}
      {!app.line && link?.url ? (
        <a
          className="inline-flex items-center gap-1 text-xs text-accent-fg underline-offset-2 hover:underline"
          href={link.url}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          {(link.title || link.id) + ' - open it'} <Icon icon={ExternalLink} />
        </a>
      ) : null}
      {app.package ? (
        <div className="text-xs text-muted">
          {app.package.name} · <span className="tabular">{priceBand(app.package, '')}</span>
        </div>
      ) : null}
    </>
  );
}

function Row({ lead, queue, q, selected, active, onToggle, onOpen, onApprove, onVerify }) {
  return (
    <div
      role="row"
      aria-selected={selected}
      onClick={onOpen}
      className={cx(
        GRID,
        'group relative cursor-pointer border-b border-line px-3 py-2.5 text-sm transition-colors duration-150',
        selected ? 'bg-accent-soft' : active ? 'bg-wash-strong' : 'hover:bg-wash'
      )}
    >
      {active ? <span className="absolute inset-y-0 left-0 w-0.5 bg-accent-fg" aria-hidden="true" /> : null}
      <div role="cell" onClick={(e) => e.stopPropagation()} className="flex items-center">
        <Checkbox checked={selected} onChange={onToggle} aria-label={'Select ' + lead.name} />
      </div>
      <div role="cell">
        <ScoreChip value={lead.score} tone={tierTone(lead.tier)} />
      </div>
      <div role="cell">{lead.confidence != null ? <ScoreChip value={lead.confidence} suffix="%" tone={confidenceTone(lead.confidenceLevel)} /> : null}</div>
      <div role="cell">
        <DealChip lead={lead} label={null} />
      </div>
      <div role="cell" className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium text-fg">{lead.name}</span>
          <ValueTier tier={lead.valueTier} />
        </div>
        <div className="truncate text-xs text-faint">{[lead.category, lead.locality || lead.address].filter(Boolean).join(' · ')}</div>
        {/* In the approvable queues the line to open the call with sits right under the name. */}
        {q.approvable && queue !== 'apps' ? (
          <div className="mt-0.5 line-clamp-2 text-sm leading-snug text-muted">{lead.pitch || (lead.deal?.reasons || [])[0] || ''}</div>
        ) : null}
        {lead.exclusionLabel ? <div className="mt-0.5 text-xs text-bad-fg">{lead.exclusionLabel}</div> : null}
      </div>
      <div role="cell" className={KNOWN_COL}>
        <KnownBadges lead={lead} />
      </div>
      <div role="cell" className="min-w-0 text-sm leading-snug">
        {queue === 'apps' ? (
          <AppPitchCell app={lead.app} />
        ) : q.approvable ? (
          lead.package ? (
            <>
              <div className="truncate text-fg">{lead.package.name}</div>
              <div className="tabular text-xs text-muted">{priceBand(lead.package)}</div>
            </>
          ) : (
            <span className="text-faint">-</span>
          )
        ) : (
          <span className="text-muted">{(lead.missingData || []).slice(0, 2).join(', ') || '-'}</span>
        )}
      </div>
      <div role="cell" className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <span className="hidden items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 xl:flex">
          {q.approvable ? (
            <Button size="sm" variant="secondary" icon={Check} onClick={onApprove} aria-label={'Approve ' + lead.name}>
              Approve
            </Button>
          ) : q.verifiable ? (
            <Button size="sm" variant="secondary" icon={Zap} onClick={onVerify} aria-label={'Verify ' + lead.name}>
              Verify
            </Button>
          ) : null}
        </span>
        <Button size="sm" variant="secondary" icon={PanelRightOpen} onClick={onOpen} aria-label={'Open ' + lead.name}>
          Open
        </Button>
      </div>
    </div>
  );
}

/** An evidence-backed account from the engines, with its three one-click gates. */
function AccountCard({ acc, onReview, onEvidence }) {
  const [busy, setBusy] = useState(null);
  const act = async (action) => {
    setBusy(action);
    await onReview(acc.id, action);
    setBusy(null);
  };
  const warmth = acc.warmth_state === 'Warm' ? 'good' : acc.warmth_state === 'PreWarm' ? 'accent' : 'neutral';
  const row = (label, value) => (
    <div className="grid grid-cols-[124px_minmax(0,1fr)] gap-3 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className={value ? 'text-fg' : 'text-faint'}>{value || 'Not recorded'}</dd>
    </div>
  );
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-md font-semibold tracking-tight text-fg">{acc.canonical_name}</h2>
          <p className="truncate text-xs text-faint">{[acc.domain, acc.country, acc.sector].filter(Boolean).join(' · ')}</p>
        </div>
        {acc.warmth_state ? <Badge tone={warmth}>{acc.warmth_state}</Badge> : null}
        {acc.total_score != null ? <ScoreChip label="Score" value={acc.total_score} tone={acc.total_score >= 70 ? 'hot' : acc.total_score >= 50 ? 'warm' : 'cold'} /> : null}
      </div>
      <dl className="flex flex-col gap-1.5">
        {row('Why this company', acc.why_company)}
        {row('Why now', acc.why_now)}
        {row(
          'Proposed service',
          (acc.recommended_service || 'Offer not determined') +
            ' · ' +
            (acc.estimated_value == null ? 'Budget undisclosed' : money(acc.estimated_value, acc.metadata?.currency || 'USD'))
        )}
        {row('Last verified', acc.last_verified_at ? dateTime(acc.last_verified_at) : 'Unverified')}
      </dl>
      {/* One-click human gates. Nothing here is approved in bulk. */}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <Button size="sm" variant="primary" icon={Check} loading={busy === 'approve'} disabled={Boolean(busy)} onClick={() => act('approve')}>
          Approve opportunity
        </Button>
        <Button size="sm" icon={Eye} loading={busy === 'watch'} disabled={Boolean(busy)} onClick={() => act('watch')}>
          Add to watchlist (48h)
        </Button>
        <Button size="sm" icon={FileText} onClick={() => onEvidence(acc.id)}>
          Evidence and drafts
        </Button>
        {acc.metadata?.foreign_deal_id ? (
          <Button size="sm" icon={UserPlus} to={'/foreign-deals/archive?deal=' + encodeURIComponent(acc.metadata.foreign_deal_id)}>
            Assign in CRM
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button size="sm" variant="danger" icon={X} loading={busy === 'reject'} disabled={Boolean(busy)} onClick={() => act('reject')}>
          Reject
        </Button>
      </div>
    </Card>
  );
}

function ListSkeleton() {
  return (
    // Hidden from assistive tech: the table says it is busy instead, and a table may only hold rows.
    <div aria-hidden="true">
      {Array.from({ length: 9 }).map((_, i) => (
        <div key={i} className={cx(GRID, 'h-[68px] border-b border-line px-3')}>
          <Skeleton className="size-4" />
          <Skeleton className="h-5 w-9" />
          <Skeleton className="h-5 w-11" />
          <Skeleton className="h-5 w-12" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-56 max-w-full" />
            <Skeleton className="h-3 w-40 max-w-full" />
          </div>
          <Skeleton className={cx('h-5 w-28', KNOWN_COL)} />
          <Skeleton className="h-4 w-36 max-w-full" />
          <span />
        </div>
      ))}
    </div>
  );
}

/**
 * The queues a lead passes through between a sweep and a phone call.
 *
 * Approving is the only thing that puts a lead onto a board. Verification
 * alone never does, and assigning does not approve.
 */
export default function Review() {
  const app = useApp();
  const toast = useToast();
  const { counts, refreshCounts, notify, openLead } = useLeads();
  const { mainRef } = useShell();

  /**
   * The queue, the app filter and every filter live in the URL. A refresh, the
   * back button and a link sent to a rep all land on exactly the same list -
   * /review?queue=apps&category=coaching_class - instead of resetting to
   * "Close this week" with nothing applied.
   */
  const [params, setParams] = useSearchParams();
  const queue = QUEUES[params.get('queue')] ? params.get('queue') : 'hot';
  const appFilter = APP_FILTER_VALUES.includes(params.get('app')) ? params.get('app') : 'no_app';
  const filterKey = FILTER_KEYS.map((k) => k + '=' + (params.get(k) || '')).join('&');
  const filters = useMemo(() => {
    const f = {};
    for (const k of FILTER_KEYS) if (params.get(k)) f[k] = params.get(k);
    return f;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  // Switching queue clears the filters in the same step - a locality that made
  // sense in one queue usually returns nothing in another. One URL change, so
  // one load, rather than a load with the old filters and then another.
  const setQueue = (k) => setParams(k === 'hot' ? {} : { queue: k });
  const setAppFilter = (v) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (v === 'no_app') next.delete('app');
        else next.set('app', v);
        return next;
      },
      { replace: true }
    );
  // A patch, merged into whatever the URL holds now.
  const patchFilters = (patch) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const [k, v] of Object.entries(patch)) {
          if (!FILTER_KEYS.includes(k)) continue;
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true }
    );
  const clearFilters = () =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const k of FILTER_KEYS) next.delete(k);
        return next;
      },
      { replace: true }
    );

  const q = QUEUES[queue];

  const [leads, setLeads] = useState([]);
  const [platformAccounts, setPlatformAccounts] = useState([]);
  // { id, data } - the account whose evidence and drafts are open; data is null while it loads.
  const [dossier, setDossier] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [assignTo, setAssignTo] = useState('');
  const [fastQueue, setFastQueue] = useState(null);
  const [facets, setFacets] = useState(null);
  const [totalInQueue, setTotalInQueue] = useState(null);
  const [matchCount, setMatchCount] = useState(null);
  const [appSummary, setAppSummary] = useState(null);
  const [active, setActive] = useState(-1);
  const searchRef = useRef(null);

  // Filtering happens in the database, not in the browser. With hundreds of
  // leads a client-side filter would be filtering whatever slice happened to
  // load, which quietly lies about the counts.
  //
  // Only the newest load may write to the screen. Each one cancels the one
  // before it: an older answer (the search as it was two keystrokes ago, the
  // queue you just left) used to arrive late and overwrite the right one.
  const inFlight = useRef(null);
  const viewKey = queue + '|' + appFilter + '|' + filterKey;
  const load = useCallback(
    async ({ withCounts = true } = {}) => {
      inFlight.current?.abort();
      const ctrl = new AbortController();
      inFlight.current = ctrl;
      setLoading(true);
      // Counted, not listed: a queue's badge is the server's count with the
      // queue's own filters, never the length of a 400-row page.
      if (withCounts) refreshCounts();
      try {
        if (QUEUES[queue].isPlatform) {
          const r = await api.listAccounts({ limit: 100, review: '1' }, ctrl.signal);
          if (ctrl.signal.aborted) return;
          setPlatformAccounts(r.accounts || []);
          setLeads([]);
          setSelected(new Set());
          setLoadedKey(viewKey);
          return;
        }
        const base = { ...queueParams(queue, appFilter), limit: 400 };
        const all = { ...base, ...filters };
        const filtered = Object.keys(filters).length > 0;

        // The facets are counted from every filter in force, queue and picked
        // alike, and report the match count.
        //
        // A lead row is about 8 KB and the API does not compress, so 400 of them
        // is a few megabytes. The first screenful comes first and is drawn at
        // once; the rest of the page follows in the background and replaces it
        // in the same order.
        const [rows, facetData, queueTotal] = await Promise.all([
          api.listLeads({ ...all, limit: FIRST_PAGE }, ctrl.signal),
          api.leadFacets(all, ctrl.signal),
          filtered ? api.leadCount(base, ctrl.signal) : null,
        ]);
        if (ctrl.signal.aborted) return;
        if (queue === 'apps') api.appSummary().then(setAppSummary).catch(() => {});

        setLeads(rows);
        setFacets(facetData);
        setMatchCount(facetData.matching);
        setTotalInQueue(filtered ? queueTotal.count : facetData.matching);
        setSelected(new Set());
        setLoadedKey(viewKey);
        setLoading(false);

        if (rows.length === FIRST_PAGE && facetData.matching > FIRST_PAGE) {
          const rest = await api.listLeads(all, ctrl.signal);
          if (!ctrl.signal.aborted) setLeads(rest);
        }
      } catch (e) {
        if (e.name !== 'AbortError' && !ctrl.signal.aborted) toast.error(e);
      } finally {
        if (inFlight.current === ctrl) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queue, filters, appFilter]
  );

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => () => inFlight.current?.abort(), []);
  // Something changed elsewhere (the drawer, a sweep): reload. The counts are already being refreshed by whoever said so.
  useLeadsChanged(() => load({ withCounts: false }));

  const visible = leads;
  // Rows from the previous view are not this view's rows; show a skeleton rather than the wrong list.
  const stale = loadedKey !== viewKey;
  const selectedLeads = visible.filter((l) => selected.has(l.id));

  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const allSelected = visible.length > 0 && visible.every((l) => selected.has(l.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(visible.map((l) => l.id)));

  const act = async (decision, ids = [...selected]) => {
    if (!ids.length) return;
    try {
      const r = await api.reviewLeads({ ids, decision, assignTo: (decision === 'approved' && assignTo) || undefined });
      toast.success(r.updated + ' lead(s) ' + decision + '.');
      notify();
    } catch (e) {
      // The guards are the product working: an unqualified or under-evidenced lead cannot be approved, and the server says why.
      toast.error(e);
    }
  };

  /**
   * Approve, then spread across the team. Two steps on purpose: assignment no
   * longer approves anything, so the approval decision stays explicit even when
   * a team lead does both in one click.
   */
  const approveAndAutoAssign = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    try {
      await api.reviewLeads({ ids, decision: 'approved' });
      const r = await api.assignLeads({ ids, auto: true });
      toast.success('Approved ' + ids.length + ', assigned ' + r.assigned.length + ' round-robin.');
      if (r.skipped.length) toast.info(r.skipped.length + ' unassigned: ' + r.skipped[0].reason);
      notify();
    } catch (e) {
      toast.error(e);
    }
  };

  /**
   * Exports exactly what the filters currently select, not the page you can
   * see - the server shares one filter implementation across list, count and
   * export, so the file matches the header count.
   */
  const exportCsv = () => {
    const p = new URLSearchParams({
      ...queueParams(queue, appFilter),
      ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null)),
      limit: '50000',
    });
    window.open('/api/leads/export.csv?' + p.toString(), '_blank');
    toast.info('Exporting ' + (matchCount ?? '') + ' leads.');
  };
  const exportSelected = () => {
    window.open('/api/leads/export.csv?ids=' + [...selected].join(',') + '&includeDisqualified=true&limit=50000', '_blank');
  };

  /**
   * Check recalled leads against live web search, one at a time so progress is
   * visible. Confirms existence and pulls in websites and follower counts the
   * search turns up.
   */
  const [researching, setResearching] = useState(null);
  const researchVerify = async () => {
    const list = (selected.size ? visible.filter((l) => selected.has(l.id)) : visible).slice(0, 40);
    if (!list.length) return;
    let confirmed = 0;
    for (let i = 0; i < list.length; i++) {
      setResearching({ i: i + 1, total: list.length, name: list[i].name });
      try {
        const r = await api.verifyByResearch(list[i].id);
        if (r.confirmed) confirmed++;
      } catch {
        /* keep going - one bad lead should not stop the batch */
      }
    }
    setResearching(null);
    toast.success(confirmed + ' of ' + list.length + ' confirmed against live search.');
    notify();
  };

  const startFastVerify = (subset) => {
    const list = subset && subset.length ? subset : visible;
    if (!list.length) return toast.info('Nothing to verify here.');
    setFastQueue(list);
    return undefined;
  };

  /**
   * Background lookups for the selection, or for the most valuable leads still
   * missing the fact. Each button says what it queued; the work runs on the
   * server and the queue is worth a refresh a few minutes later.
   */
  const [bulk, setBulk] = useState({});
  const runBulk = async (key, fn, describe) => {
    setBulk((b) => ({ ...b, [key]: 'running' }));
    try {
      const ids = selected.size ? [...selected] : undefined;
      const r = await fn(ids);
      toast.success(describe(r));
      setBulk((b) => ({ ...b, [key]: r.queued ? r.queued + ' queued' : 'done' }));
    } catch (e) {
      toast.error(e);
      setBulk((b) => ({ ...b, [key]: null }));
      return;
    }
    setTimeout(() => setBulk((b) => ({ ...b, [key]: null })), 4000);
  };
  // Google reviews, rating, phone and trading status for directory leads, from a Maps lookup each.
  const lookUpOnMaps = () =>
    runBulk(
      'maps',
      (ids) => api.enrichMapsBulk({ ids, limit: ids ? ids.length : 150 }),
      (r) => (r.queued ? r.queued + ' Maps lookups queued. Refresh in a few minutes.' : r.note)
    );
  const enrichSocial = () =>
    runBulk(
      'social',
      (ids) => api.enrichSocialBulk({ ids, limit: ids ? ids.length : 100 }),
      (r) => (r.queued ? r.queued + ' social searches queued. Refresh in a few minutes.' : r.note || 'Nothing to enrich.')
    );
  // Schools and coaching classes: a free look at their site and the App Store, plus one billed Google Play search each.
  const checkApps = () =>
    runBulk(
      'apps',
      (ids) => api.appCheckBulk({ ids, limit: ids ? ids.length : 100 }),
      (r) => {
        api.appSummary().then(setAppSummary).catch(() => {});
        return r.queued ? r.queued + ' app checks queued - about 15 seconds each. Refresh in a few minutes.' : r.note;
      }
    );
  const bulkLabel = (key, idle) => (bulk[key] === 'running' ? 'Queuing' : bulk[key] ? bulk[key] : idle);
  const bulkIcon = (key, idle) => (bulk[key] && bulk[key] !== 'running' ? Check : idle);

  const openDossier = async (id) => {
    setDossier({ id, data: null });
    try {
      const data = await api.getAccountEvidence(id);
      setDossier((d) => (d?.id === id ? { id, data } : d));
    } catch (e) {
      setDossier(null);
      toast.error(e);
    }
  };

  const handleReviewAccount = async (id, action) => {
    try {
      const result = await api.reviewAccount(id, { action });
      toast.success({ approve: 'Account approved.', watch: 'Account added to the watchlist.', reject: 'Account rejected.' }[action] || 'Done.');
      // Approving writes a draft; show it with its evidence so it is read before it is sent.
      if (result?.draft) openDossier(id);
      const updated = await api.listAccounts({ limit: 100, review: '1' });
      setPlatformAccounts(updated.accounts || []);
      refreshCounts();
    } catch (e) {
      toast.error(e);
    }
  };

  /* ---------------- the list: only the rows on screen are in the page ---------------- */

  const topRef = useRef(null);
  const listRef = useRef(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const sc = mainRef.current;
    const measure = () => {
      if (!listRef.current || !sc) return;
      setScrollMargin(Math.round(listRef.current.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop));
    };
    measure();
    if (!topRef.current) return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(topRef.current);
    return () => ro.disconnect();
  }, [mainRef, queue, stale, visible.length]);

  const virt = useVirtualizer({
    count: visible.length,
    getScrollElement: () => mainRef.current,
    estimateSize: () => 68,
    overscan: 12,
    scrollMargin,
    getItemKey: (i) => visible[i].id,
  });

  useEffect(() => {
    setActive(-1);
  }, [viewKey]);

  const move = (delta) => {
    if (!visible.length) return;
    const next = Math.max(0, Math.min(visible.length - 1, (active < 0 ? (delta > 0 ? -1 : 0) : active) + delta));
    setActive(next);
    virt.scrollToIndex(next, { align: 'auto' });
  };
  const onControl = (e) => e.target instanceof Element && e.target.closest('button, a, [role="radio"], [role="combobox"], [role="tab"], [role="switch"]');

  useHotkeys(
    {
      j: () => move(1),
      k: () => move(-1),
      x: () => (active >= 0 && visible[active] ? toggle(visible[active].id) : false),
      Enter: (e) => {
        if (onControl(e) || active < 0 || !visible[active]) return false;
        openLead(visible[active].id);
        return true;
      },
      '/': () => searchRef.current?.focus(),
      v: () => (q.verifiable && visible.length ? startFastVerify(selectedLeads) : false),
    },
    { enabled: !q.isPlatform && !fastQueue }
  );

  const lookupQueues = ['hot', 'enrich', 'review'].includes(queue);
  const reps = app.users.filter((u) => u.role === 'rep');
  const filtered = Object.keys(filters).length > 0;

  return (
    <Page wide className="flex min-h-full flex-col">
      <div ref={topRef} className="flex flex-col gap-4">
        <header className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-96">
            <div className="flex items-center gap-1.5">
              <h1 className="text-xl font-semibold tracking-tight text-fg">{q.label}</h1>
              <InfoTip content={q.blurb} label={'About ' + q.label} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {app.modes.mapsLookup && lookupQueues ? (
              <Tooltip content="Review count, rating, phone and trading status from Google Maps">
                <Button icon={bulkIcon('maps', MapPin)} loading={bulk.maps === 'running'} disabled={bulk.maps === 'running'} onClick={lookUpOnMaps}>
                  {bulkLabel('maps', 'Look up Google reviews' + (selected.size ? ' (' + selected.size + ')' : ''))}
                </Button>
              </Tooltip>
            ) : null}
            {app.modes.socialLookup && lookupQueues ? (
              <Tooltip
                content={
                  app.modes.socialMethod === 'meta_graph_api'
                    ? "Followers, posts and last post from Instagram's own API"
                    : 'Instagram handle and Facebook/LinkedIn pages via Google search - follower counts are rarely in search results'
                }
              >
                <Button icon={bulkIcon('social', AtSign)} loading={bulk.social === 'running'} disabled={bulk.social === 'running'} onClick={enrichSocial}>
                  {bulkLabel('social', 'Find social presence' + (selected.size ? ' (' + selected.size + ')' : ''))}
                </Button>
              </Tooltip>
            ) : null}
            {queue === 'apps' && app.modes.appCheck ? (
              <Tooltip content="Their site, the App Store, and a cited Google Play search">
                <Button icon={bulkIcon('apps', Smartphone)} loading={bulk.apps === 'running'} disabled={bulk.apps === 'running'} onClick={checkApps}>
                  {bulkLabel(
                    'apps',
                    selected.size
                      ? 'Check ' + selected.size + ' for an app'
                      : 'Check for apps' + (appSummary?.counts?.unchecked ? ' (' + appSummary.counts.unchecked + ' unchecked)' : '')
                  )}
                </Button>
              </Tooltip>
            ) : null}
            {queue === 'confirm' && visible.length > 0 ? (
              <Button icon={SearchCheck} onClick={researchVerify} loading={Boolean(researching)} disabled={Boolean(researching)}>
                {researching ? 'Researching ' + researching.i + '/' + researching.total : 'Research and verify' + (selected.size ? ' ' + selected.size : '')}
              </Button>
            ) : null}
            {q.verifiable && visible.length > 0 ? (
              <Button variant="primary" icon={Zap} onClick={() => startFastVerify(selectedLeads)}>
                Verify {selected.size > 0 ? selected.size + ' selected' : 'these'} fast <Kbd inverse>V</Kbd>
              </Button>
            ) : null}
            {!q.isPlatform ? (
              <Button icon={Download} onClick={exportCsv} disabled={!matchCount}>
                Export CSV{matchCount ? ' (' + matchCount.toLocaleString() + ')' : ''}
              </Button>
            ) : null}
            <Button variant="ghost" icon={RefreshCw} onClick={() => notify()}>
              Refresh
            </Button>
          </div>
        </header>

        <SegmentedControl
          label="Queue"
          value={queue}
          onChange={setQueue}
          options={QUEUE_KEYS.map((k) => ({ value: k, label: QUEUES[k].label, icon: QUEUES[k].icon, count: counts[k] ?? undefined }))}
        />

        {queue === 'apps' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {APP_FILTERS.map(([value, label]) => {
              const n = appSummary?.counts ? value.split(',').reduce((sum, s) => sum + (appSummary.counts[s] || 0), 0) : null;
              return (
                <Chip key={value} selected={appFilter === value} count={n ?? 'pending'} onClick={() => setAppFilter(value)}>
                  {label}
                </Chip>
              );
            })}
            {appSummary?.queued > 0 ? (
              <span className="ml-2 flex items-center gap-1.5 text-xs text-muted">
                <span className="size-1.5 animate-pulse-soft rounded-full bg-accent-fg" aria-hidden="true" />
                <span className="tabular">{appSummary.queued}</span> checks running
              </span>
            ) : null}
            {app.modes.appCheck === false ? (
              <span className="ml-2 text-xs text-bad-fg">The Google Play search needs OPENAI_API_KEY (or a working GEMINI_API_KEY) - app checks are off.</span>
            ) : null}
          </div>
        ) : null}

        {!q.isPlatform ? (
          <FilterBar
            facets={facets}
            value={filters}
            fixed={queueParams(queue, appFilter)}
            onChange={patchFilters}
            onClear={clearFilters}
            resultCount={stale ? null : matchCount}
            totalCount={totalInQueue}
            shownCount={leads.length}
            searchRef={searchRef}
          />
        ) : null}

      </div>

      <div className="mt-4 flex-1">
        {q.isPlatform ? (
          stale ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" aria-busy="true">
              <Skeleton className="h-56" />
              <Skeleton className="h-56" />
            </div>
          ) : platformAccounts.length === 0 ? (
            <Card>
              <EmptyState
                icon={Radar}
                title="No Platform Signals in Queue"
                action={
                  <Button variant="primary" to="/foreign-deals" icon={Compass}>
                    Open Foreign Deals
                  </Button>
                }
              >
                Run international client discovery. Only source-verified opportunities appear here.
              </EmptyState>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {platformAccounts.map((acc) => (
                <AccountCard key={acc.id} acc={acc} onReview={handleReviewAccount} onEvidence={openDossier} />
              ))}
            </div>
          )
        ) : (
          <div role="table" aria-label={q.label} aria-rowcount={visible.length} aria-busy={stale || undefined} className="rounded-lg border border-line bg-panel">
            <div role="row" className={cx(GRID, 'sticky top-0 z-10 h-9 rounded-t-lg border-b border-line bg-panel px-3 text-2xs font-medium uppercase tracking-wider text-faint')}>
              <div role="columnheader" className="flex items-center">
                <Checkbox checked={allSelected} onChange={toggleAll} aria-label="Select all" disabled={!visible.length} />
              </div>
              <div role="columnheader">
                <Explain tip="Opportunity: is this worth selling to">Opp</Explain>
              </div>
              <div role="columnheader">
                <Explain tip="Confidence: how much of this record is evidenced">Conf</Explain>
              </div>
              <div role="columnheader">
                <Explain tip="Deal readiness: can a big deal close this week - size, visible pain, and a reachable owner">Deal</Explain>
              </div>
              <div role="columnheader">
                <Explain tip="The T1 / T2 / T3 badge beside a name is what its category is worth to an agency">Business</Explain>
              </div>
              <div role="columnheader" className={KNOWN_COL}>Known</div>
              <div role="columnheader">{queue === 'apps' ? 'App pitch' : q.approvable ? 'Package to pitch' : 'Missing'}</div>
              <div role="columnheader" />
            </div>

            {stale ? (
              <ListSkeleton />
            ) : visible.length === 0 ? (
              <div role="row">
              <div role="cell" aria-colspan={8}>
              <EmptyState
                icon={queue === 'rejected' ? Ban : q.icon}
                title={
                  filtered
                    ? 'Nothing matches these filters'
                    : queue === 'apps'
                      ? appFilter === 'no_app'
                        ? 'Nothing confirmed app-less yet'
                        : 'Nothing in this group'
                      : EMPTY[queue]?.title || 'Nothing here'
                }
                action={
                  filtered ? (
                    <Button onClick={clearFilters} icon={X}>
                      Clear filters
                    </Button>
                  ) : queue === 'apps' ? (
                    <Button to="/discovery" variant="primary" icon={Compass}>
                      Go to Discovery
                    </Button>
                  ) : EMPTY[queue]?.to ? (
                    <Button to={EMPTY[queue].to} variant="primary" iconRight={ArrowRight}>
                      {EMPTY[queue].cta}
                    </Button>
                  ) : null
                }
              >
                {filtered
                  ? 'The queue has leads, but none with every filter applied. Clear a filter to widen it.'
                  : queue === 'apps'
                    ? appFilter === 'no_app'
                      ? 'Sweep "Schools and coaching" or "News and media" (app pitch) in Discovery, or press Check for apps - each lead is checked on its site, Google Play and the App Store.'
                      : 'No leads have this app verdict.'
                    : EMPTY[queue]?.text}
              </EmptyState>
              </div>
              </div>
            ) : (
              <>
              {q.verifiable && (matchCount ?? visible.length) > 30 ? (
                // A full-width row of its own, so the table keeps only rows as children.
                <div role="row" className="border-b border-line p-3">
                  <div role="cell" aria-colspan={8}>
                    <Callout tone="info" title={(matchCount ?? visible.length).toLocaleString() + ' leads.'}>
                      <span className="inline-flex items-center gap-1">
                        Use <strong className="font-semibold">Verify fast</strong> - about 15 seconds each.
                        <InfoTip
                          label="About Verify fast"
                          content="One lead on screen, Maps one key away, three fields, Enter for the next. They are ordered by what the category is worth and whether a phone number is already known, so the valuable ones come first and you can stop whenever you have enough."
                        />
                      </span>
                    </Callout>
                  </div>
                </div>
              ) : null}
              <div ref={listRef} role="rowgroup" className={cx('relative h-(--h) transition-opacity duration-150', loading && 'opacity-60')} style={{ '--h': virt.getTotalSize() + 'px' }}>
                {virt.getVirtualItems().map((v) => {
                  const l = visible[v.index];
                  return (
                    <div
                      key={v.key}
                      data-index={v.index}
                      ref={virt.measureElement}
                      className="absolute left-0 top-0 w-full translate-y-(--y)"
                      style={{ '--y': v.start - virt.options.scrollMargin + 'px' }}
                    >
                      <Row
                        lead={l}
                        queue={queue}
                        q={q}
                        selected={selected.has(l.id)}
                        active={v.index === active}
                        onToggle={() => toggle(l.id)}
                        onOpen={() => {
                          setActive(v.index);
                          openLead(l.id);
                        }}
                        onApprove={() => act('approved', [l.id])}
                        onVerify={() => startFastVerify([l])}
                      />
                    </div>
                  );
                })}
              </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* The bulk bar floats over the list while anything is selected. */}
      {selected.size > 0 ? (
        <div className="pointer-events-none sticky bottom-5 z-20 mt-4 flex justify-center">
          <div role="toolbar" aria-label="Bulk actions" className="pointer-events-auto flex max-w-full animate-pop-in flex-wrap items-center gap-2 rounded-xl bg-overlay px-3 py-2 shadow-overlay">
            <strong className="tabular px-1 text-sm font-semibold text-fg">{selected.size} selected</strong>
            <span className="h-5 w-px bg-line-strong" aria-hidden="true" />
            {q.approvable ? (
              <>
                <Select
                  aria-label="Assign on approval"
                  size="sm"
                  className="w-52"
                  value={assignTo}
                  onChange={setAssignTo}
                  options={[{ value: '', label: 'Approve without assigning' }, ...reps.map((u) => ({ value: u.id, label: 'Assign to ' + u.name }))]}
                />
                <Button size="sm" variant="primary" icon={Check} onClick={() => act('approved')}>
                  {assignTo ? 'Approve and assign' : 'Approve'}
                </Button>
                <Tooltip content="Approve, then share them round-robin across the reps who have room">
                  <Button size="sm" onClick={approveAndAutoAssign}>
                    Approve and spread
                  </Button>
                </Tooltip>
              </>
            ) : null}
            {q.verifiable ? (
              <Button size="sm" icon={Zap} onClick={() => startFastVerify(selectedLeads)}>
                Verify these
              </Button>
            ) : null}
            {app.modes.mapsLookup && lookupQueues ? (
              <Button size="sm" variant="ghost" icon={bulkIcon('maps', MapPin)} disabled={bulk.maps === 'running'} onClick={lookUpOnMaps}>
                {bulkLabel('maps', 'Maps lookup')}
              </Button>
            ) : null}
            {app.modes.socialLookup && lookupQueues ? (
              <Button size="sm" variant="ghost" icon={bulkIcon('social', AtSign)} disabled={bulk.social === 'running'} onClick={enrichSocial}>
                {bulkLabel('social', 'Social search')}
              </Button>
            ) : null}
            {queue === 'apps' && app.modes.appCheck ? (
              <Button size="sm" variant="ghost" icon={bulkIcon('apps', Smartphone)} disabled={bulk.apps === 'running'} onClick={checkApps}>
                {bulkLabel('apps', 'App check')}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => act('hold')}>
              Hold
            </Button>
            <Button size="sm" variant="ghost" icon={Download} onClick={exportSelected}>
              Export {selected.size}
            </Button>
            <Button size="sm" variant="danger" icon={Ban} onClick={() => act('rejected')}>
              Reject {selected.size}
            </Button>
            <Tooltip content="Clear the selection">
              <button
                type="button"
                aria-label="Clear the selection"
                onClick={() => setSelected(new Set())}
                className="flex size-7 items-center justify-center rounded-sm text-faint hover:bg-wash-strong hover:text-fg"
              >
                <Icon icon={X} />
              </button>
            </Tooltip>
          </div>
        </div>
      ) : null}

      {dossier ? (
        <Suspense fallback={null}>
          <AccountDossier dossier={dossier.data} loading={!dossier.data} onClose={() => setDossier(null)} />
        </Suspense>
      ) : null}

      {fastQueue ? (
        <Suspense fallback={null}>
          <FastVerify
            queue={fastQueue}
            onClose={() => {
              setFastQueue(null);
              notify();
            }}
            onProgress={() => {}}
          />
        </Suspense>
      ) : null}
    </Page>
  );
}
