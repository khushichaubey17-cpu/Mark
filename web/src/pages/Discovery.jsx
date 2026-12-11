import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, Check, MapPin, Play, SlidersHorizontal } from 'lucide-react';
import api from '../api.js';
import { useApp, useSweeps } from '../app/context.js';
import { cx } from '../lib/cx.js';
import { VALUE_TIER_LABEL, valueTierTone } from '../lib/bands.js';
import { humanize, usd } from '../lib/format.js';
import { Icon, Spinner } from '../ui/Icon.jsx';
import { Badge, Chip } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { Checkbox, Field, Input, SearchInput } from '../ui/Field.jsx';
import { Stat } from '../ui/Figures.jsx';
import { Select } from '../ui/Select.jsx';
import { Callout, Card, Overline, Page, PageHeader, Stepper } from '../ui/Surface.jsx';
import { SegmentedControl } from '../ui/Tabs.jsx';
import { useToast } from '../ui/Toast.jsx';
import { Tooltip } from '../ui/Tooltip.jsx';
import { inFlight } from '../app/Sweeps.jsx';
import { ProviderPanel, Workspaces } from '../features/discovery/Sourcing.jsx';
import { Comparison, FinishedRun, LiveRun, SweepHistory, isFinished } from '../features/discovery/RunPanels.jsx';

/** A source the operator can pick, with its trade-off stated. Whether it can run is a server fact. */
function SourceCard({ src, selected, onPick }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-disabled={!src.available}
      onClick={() => src.available && onPick(src.id)}
      className={cx(
        'flex flex-col gap-1.5 rounded-md border p-3 text-left transition-colors duration-150',
        selected ? 'border-accent-fg bg-accent-soft' : 'border-line bg-raised',
        src.available ? 'hover:border-line-strong' : 'cursor-not-allowed opacity-55'
      )}
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className={cx('flex size-4 shrink-0 items-center justify-center rounded-full border', selected ? 'border-accent bg-accent' : 'border-line-strong')} aria-hidden="true">
          {selected ? <span className="size-1.5 rounded-full bg-on-accent" /> : null}
        </span>
        <strong className="text-sm font-semibold text-fg">{src.label}</strong>
        {src.recommended && src.available ? <Badge tone="good">recommended</Badge> : null}
        {!src.available ? <Badge tone="neutral">{/refused/i.test(src.unavailableReason || '') ? 'key refused' : 'no key'}</Badge> : null}
      </span>
      <span className="text-sm leading-snug text-muted">{src.note}</span>
      <span className="text-xs leading-snug text-faint">{src.caveat}</span>
      {!src.available && src.unavailableReason ? <span className="text-xs text-bad-fg">{src.unavailableReason}</span> : null}
    </button>
  );
}

/**
 * Pick anywhere on earth, pick what you sell into, and sweep it. Businesses
 * come back scored and sitting in the review queues - nothing reaches a rep
 * until a person approves it.
 */
export default function Discovery() {
  const app = useApp();
  const toast = useToast();
  const sweeps = useSweeps();

  const [mode, setMode] = useState('local');
  const [showProviders, setShowProviders] = useState(false);
  const [step, setStep] = useState(0);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [area, setArea] = useState(null);
  const [radiusKm, setRadiusKm] = useState(5);
  const [selected, setSelected] = useState(new Set(app.presets.balanced.ids));
  const [minReviews, setMinReviews] = useState(0);
  const [requestLimit, setRequestLimit] = useState(0);
  // The configured source, unless the server says it cannot run - then the
  // best one that can, so the first click is not a sweep that fails.
  const [source, setSourceState] = useState(() => {
    const all = app.discoverySources || [];
    const configured = all.find((s) => s.id === app.modes.discoverySource);
    if (!configured || configured.available) return app.modes.discoverySource;
    return (all.find((s) => s.available && s.recommended) || all.find((s) => s.available) || configured).id;
  });
  const [maxPages, setMaxPages] = useState(source === 'combined' ? app.modes.combinedPasses || 1 : app.modes.maxPages || 3);
  const setSource = (id) => {
    if (id === source) return;
    setSourceState(id);
    setMaxPages(id === 'combined' ? app.modes.combinedPasses || 1 : app.modes.maxPages || 3);
  };
  // Directory sources carry no review count - the whole demand score - so each
  // new lead can be looked up on Google Maps after the sweep.
  const [enrichMaps, setEnrichMaps] = useState(app.modes.mapsEnrichOnDiscovery !== false);
  const canEnrich = app.modes.mapsLookup && (source === 'osm' || source === 'gemini');
  const [estimate, setEstimate] = useState(null);
  const [starting, setStarting] = useState(false);
  const [viewRunId, setViewRunId] = useState(null);

  const abortRef = useRef(null);

  /* ------------- area search ------------- */

  useEffect(() => {
    if (query.trim().length < 2 || (area && query === area.label)) {
      setResults([]);
      return undefined;
    }
    const t = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSearching(true);
      try {
        const r = await api.searchAreas(query.trim(), ctrl.signal);
        setResults(r.results || []);
        if (r.warning) toast.info(r.warning);
      } catch (e) {
        if (e.name !== 'AbortError') toast.error(e);
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  useEffect(() => () => abortRef.current?.abort(), []);

  /* ------------- estimate ------------- */

  useEffect(() => {
    const ids = [...selected];
    if (!ids.length) {
      setEstimate(null);
      return;
    }
    api.estimate({ categories: ids, maxPages }).then(setEstimate).catch(() => {});
  }, [selected, maxPages]);

  /* ------------- runs ------------- */

  const { runs, loadRuns, liveRun } = sweeps;
  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  const shownRun = (viewRunId && (runs || []).find((r) => r.id === viewRunId)) || liveRun;

  /* ------------- categories ------------- */

  const byGroup = useMemo(() => {
    const g = {};
    for (const c of app.categories) (g[c.group] ||= []).push(c);
    return g;
  }, [app.categories]);

  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const toggleGroup = (group) => {
    const ids = byGroup[group].map((c) => c.id);
    const allOn = ids.every((id) => selected.has(id));
    setSelected((s) => {
      const n = new Set(s);
      ids.forEach((id) => (allOn ? n.delete(id) : n.add(id)));
      return n;
    });
  };

  const applyPreset = (key) => setSelected(new Set(app.presets[key].ids));
  const presetOn = (key) => {
    const ids = app.presets[key].ids;
    return ids.length === selected.size && ids.every((id) => selected.has(id));
  };

  /* ------------- start ------------- */

  const start = async () => {
    if (!area) {
      setStep(0);
      return toast.error('Pick an area first.');
    }
    if (!selected.size) {
      setStep(1);
      return toast.error('Pick at least one category.');
    }
    setStarting(true);
    try {
      await sweeps.start(
        {
          areaLabel: area.label,
          lat: area.lat,
          lng: area.lng,
          radiusM: Math.round(radiusKm * 1000),
          regionCode: area.countryCode || undefined,
          categories: [...selected],
          minReviews: Number(minReviews) || 0,
          maxPages,
          source,
          ...(source === 'combined' ? { requestLimit: Number(requestLimit) } : {}),
          enrichMaps: canEnrich ? enrichMaps : false,
        },
        selected.size
      );
      setViewRunId(null);
    } catch (e) {
      toast.error(e);
    } finally {
      setStarting(false);
    }
    return undefined;
  };

  const saveArea = async () => {
    if (!area) return;
    try {
      await api.saveArea({
        label: area.label,
        lat: area.lat,
        lng: area.lng,
        radiusM: Math.round(radiusKm * 1000),
        countryCode: area.countryCode,
        regionCode: area.countryCode,
      });
      await app.reload();
      toast.success('Area saved.');
    } catch (e) {
      toast.error(e);
    }
  };

  const knownSource = (app.discoverySources || []).some((s) => s.id === source);
  const pagesLabel = source === 'combined' || source === 'maps' ? 'Search batches per category' : 'Pages per category';
  const pageOptions = [1, 2, 3].map((n) => ({
    value: n,
    label:
      source === 'combined'
        ? n + ' per provider (' + n * 2 + ' discovery passes total)'
        : source === 'maps'
          ? n + ' search batch' + (n > 1 ? 'es' : '')
          : n + ' (' + n * 20 + ' results maximum)',
  }));

  // What the sweep will ask for and cost, per source. Free sources say so; a combined run cannot be priced up front.
  const summary = {
    calls: source === 'combined' ? (Number(requestLimit) === 0 ? 'Unlimited' : '≤ ' + requestLimit) : (estimate?.calls ?? 0).toLocaleString(),
    upTo: source === 'combined' ? 'Variable' : (estimate?.maxResults ?? 0).toLocaleString(),
    cost:
      source === 'combined' ? 'Per run' : source === 'places' ? usd(estimate?.costUsd ?? 0) : source === 'gemini' || source === 'maps' ? 'Tokens' : 'Free',
    costNote:
      source === 'combined'
        ? 'Tokens + search tools; report after completion'
        : source === 'places'
          ? (estimate?.tier || '') + ' tier'
          : source === 'gemini'
            ? 'about 650 tokens per category'
            : source === 'maps'
              ? maxPages + ' grounded lookups per category'
              : canEnrich && enrichMaps
                ? 'sweep free; one Maps lookup per new lead'
                : estimate?.note || 'no key, no quota',
  };

  const steps = [
    { label: 'Area', note: area ? area.label : 'anywhere on earth' },
    { label: 'What you sell', note: selected.size + ' categories' },
    { label: 'Review and run' },
  ];
  const ready = Boolean(area) && selected.size > 0;

  return (
    <Page>
      <PageHeader
        title="Discovery"
        description="Pick anywhere on earth, pick what you sell into, and sweep it. Businesses come back scored and sitting in the review queues - nothing reaches a rep until a person approves it."
        actions={
          <Button variant={showProviders ? 'accent' : 'secondary'} icon={SlidersHorizontal} onClick={() => setShowProviders(true)} aria-expanded={showProviders} aria-haspopup="dialog">
            Providers
          </Button>
        }
      />

      <div className="mt-5 flex flex-col gap-4">
        <SegmentedControl
          label="Discovery mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'local', label: 'Local area sweep', icon: MapPin, count: app.categories.length + ' categories' },
            { value: 'workspaces', label: 'Workspaces', count: 'Foreign · India · Monitoring' },
          ]}
        />

        {mode === 'workspaces' ? (
          <Workspaces />
        ) : (
          <>
            <div className="grid grid-cols-12 gap-4">
              <Card className="col-span-12 flex flex-col xl:col-span-8">
                <div className="border-b border-line px-4 py-3">
                  <Stepper steps={steps} current={step} onStep={setStep} />
                </div>

                {/* ---------------- 1. area ---------------- */}
                {step === 0 ? (
                  <div className="flex flex-col gap-4 p-4">
                    <Field label="Search any neighbourhood, suburb or city on earth" hint={<>Type any locality name, or paste coordinates like <code className="rounded-xs bg-wash-strong px-1 text-xs text-fg">18.5590, 73.8077</code>.</>}>
                      <SearchInput
                        size="lg"
                        aria-label="Search any neighbourhood, suburb or city on earth"
                        placeholder="Kothrud, Bandra West, Viman Nagar, Powai, Koregaon Park..."
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onClear={() => {
                          setQuery('');
                          setResults([]);
                        }}
                        autoFocus
                      />
                    </Field>

                    {searching ? (
                      <p className="flex items-center gap-2 text-sm text-muted">
                        <Spinner /> searching
                      </p>
                    ) : null}
                    {!searching && query.trim().length >= 2 && results.length === 0 && !(area && query === area.label) ? (
                      <p className="text-sm text-muted">Nothing found. Try adding the city, e.g. "Kothrud Pune".</p>
                    ) : null}

                    {results.length > 0 ? (
                      <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" aria-label="Places found">
                        {results.map((r, i) => (
                          <li key={i}>
                            <button
                              type="button"
                              onClick={() => {
                                setArea(r);
                                setResults([]);
                                setQuery(r.label);
                              }}
                              className="flex w-full items-start gap-3 rounded-md border border-line bg-raised px-3 py-2 text-left transition-colors duration-150 hover:border-line-strong hover:bg-raised-hover"
                            >
                              <Icon icon={MapPin} className="mt-0.5 text-faint" />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                  <span className="truncate text-sm font-medium text-fg">{r.label}</span>
                                  {r.kind ? <Badge tone="neutral">{humanize(r.kind)}</Badge> : null}
                                </span>
                                <span className="block truncate text-xs text-muted">{r.address || [r.locality, r.region, r.countryCode].filter(Boolean).join(', ')}</span>
                              </span>
                              <span className="tabular shrink-0 font-mono text-xs text-faint">
                                {r.lat.toFixed(4)}, {r.lng.toFixed(4)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {app.areas.length > 0 ? (
                      <div>
                        <Overline>Or jump to a saved area</Overline>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {app.areas.map((a) => (
                            <Chip
                              key={a.id}
                              icon={Bookmark}
                              selected={area?.label === a.label}
                              onClick={() => {
                                setArea({ label: a.label, lat: Number(a.lat), lng: Number(a.lng), countryCode: a.country_code });
                                setRadiusKm(a.radius_m / 1000);
                                setQuery(a.label);
                                setResults([]);
                              }}
                            >
                              {a.label}
                            </Chip>
                          ))}
                        </div>
                        <p className="mt-2 text-xs text-muted">Shortcuts only. Search above for anywhere else, then "Save area" to add it here.</p>
                      </div>
                    ) : null}

                    {area ? (
                      <div className="flex flex-col gap-3 rounded-md border border-line bg-raised p-3">
                        <div className="flex items-center gap-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-fg">
                            <Icon icon={MapPin} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-fg">{area.label}</div>
                            <div className="tabular font-mono text-xs text-muted">
                              {area.lat.toFixed(5)}, {area.lng.toFixed(5)}
                            </div>
                          </div>
                          <Button size="sm" variant="ghost" icon={Bookmark} onClick={saveArea}>
                            Save area
                          </Button>
                        </div>
                        <label className="flex flex-col gap-1.5">
                          <span className="flex items-baseline gap-2 text-xs font-medium text-muted">
                            Radius <span className="tabular text-sm font-semibold text-fg">{radiusKm} km</span>
                            {radiusKm >= 25 ? <span className="font-normal text-warn-fg">wide - expect noise</span> : null}
                          </span>
                          <input
                            type="range"
                            min="0.5"
                            max="50"
                            step="0.5"
                            value={radiusKm}
                            onChange={(e) => setRadiusKm(Number(e.target.value))}
                            className="slider"
                            style={{ '--fill': ((radiusKm - 0.5) / 49.5) * 100 + '%' }}
                          />
                        </label>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* ---------------- 2. categories ---------------- */}
                {step === 1 ? (
                  <div className="flex flex-col gap-4 p-4">
                    <div>
                      <Overline>Start from a preset</Overline>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {Object.entries(app.presets).map(([key, p]) => (
                          <Tooltip key={key} content={p.note}>
                            <Chip selected={presetOn(key)} count={p.ids.length} onClick={() => applyPreset(key)}>
                              {p.label}
                            </Chip>
                          </Tooltip>
                        ))}
                        <Chip onClick={() => setSelected(new Set())}>Clear</Chip>
                      </div>
                    </div>
                    <div className="flex max-h-[420px] flex-col gap-4 overflow-y-auto pr-1">
                      {Object.entries(byGroup).map(([group, cats]) => {
                        const on = cats.filter((c) => selected.has(c.id)).length;
                        return (
                          <section key={group}>
                            <div className="mb-2 flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-fg">{group}</h3>
                              <span className="tabular text-xs text-faint">
                                {on}/{cats.length}
                              </span>
                              <span className="flex-1" />
                              <Button size="sm" variant="ghost" onClick={() => toggleGroup(group)}>
                                {on === cats.length ? 'none' : 'all'}
                              </Button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {cats.map((c) => (
                                <Tooltip key={c.id} content={VALUE_TIER_LABEL[c.tier] + ' - query: "' + c.q + '"'}>
                                  <Chip selected={selected.has(c.id)} onClick={() => toggle(c.id)}>
                                    {c.label}
                                    <span data-tone={valueTierTone(c.tier)} className="rounded-xs bg-tone-soft px-1 text-2xs font-semibold text-tone-fg">
                                      {c.tier}
                                    </span>
                                  </Chip>
                                </Tooltip>
                              ))}
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* ---------------- 3. review and run ---------------- */}
                {step === 2 ? (
                  <div className="flex flex-col gap-4 p-4">
                    <div>
                      <Overline>Where should the businesses come from?</Overline>
                      {!knownSource ? (
                        <Callout tone="info" className="mt-2">
                          This server is set to <strong className="font-semibold">{humanize(source)}</strong> discovery
                          {source === 'mock' ? ', so a sweep returns synthetic leads and costs nothing' : ''}. Pick a source below to use a
                          different one for this sweep.
                        </Callout>
                      ) : null}
                      <div role="radiogroup" aria-label="Discovery source" className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                        {(app.discoverySources || []).map((src) => (
                          <SourceCard key={src.id} src={src} selected={source === src.id} onPick={setSource} />
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <Field label="Minimum reviews" hint="Businesses known to be below this never enter the queue. Unknown counts are kept.">
                        <Input type="number" numeric min="0" value={minReviews} onChange={(e) => setMinReviews(e.target.value)} />
                      </Field>
                      <Field label={pagesLabel}>
                        <Select aria-label={pagesLabel} value={maxPages} onChange={(v) => setMaxPages(Number(v))} options={pageOptions} />
                      </Field>
                      {source === 'combined' ? (
                        <Field
                          label="Maximum provider requests (0 = unlimited)"
                          hint="Both providers search each category. Results per batch vary; this limit bounds requests, not the final invoice."
                          className="md:col-span-2"
                        >
                          <Input type="number" numeric min="0" value={requestLimit} onChange={(e) => setRequestLimit(e.target.value)} />
                        </Field>
                      ) : null}
                    </div>

                    {canEnrich ? (
                      <Checkbox
                        checked={enrichMaps}
                        onChange={(e) => setEnrichMaps(e.target.checked)}
                        label="Look up Google reviews, rating and phone for each new lead"
                        description="One Maps lookup per lead, high-value categories first"
                      />
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-auto flex items-center gap-2 border-t border-line px-4 py-3">
                  <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
                    Back
                  </Button>
                  <span className="flex-1" />
                  {step < 2 ? (
                    <Button variant={ready || (step === 0 && area) ? 'primary' : 'secondary'} iconRight={ArrowRight} onClick={() => setStep((s) => Math.min(2, s + 1))}>
                      Continue
                    </Button>
                  ) : (
                    <Button variant="primary" icon={Play} disabled={!ready || starting} loading={starting} onClick={start}>
                      {starting ? 'Starting' : 'Start sweep'}
                    </Button>
                  )}
                </div>
              </Card>

              {/* The running total: what this sweep will ask for and cost, whichever step you are on. */}
              <Card className="col-span-12 flex flex-col gap-4 p-4 xl:col-span-4">
                <h2 className="text-base font-semibold tracking-tight text-fg">This sweep</h2>
                <ul className="flex flex-col gap-2 text-sm">
                  <li className="flex items-start gap-2">
                    <Icon icon={area ? Check : MapPin} className={cx('mt-0.5', area ? 'text-good-fg' : 'text-faint')} />
                    <span className="min-w-0 flex-1">
                      <span className={area ? 'text-fg' : 'text-muted'}>{area ? area.label : 'No area picked yet'}</span>
                      {area ? <span className="tabular block text-xs text-muted">within {radiusKm} km</span> : null}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Icon icon={selected.size ? Check : SlidersHorizontal} className={cx('mt-0.5', selected.size ? 'text-good-fg' : 'text-faint')} />
                    <span className={selected.size ? 'text-fg' : 'text-muted'}>
                      <span className="tabular">{selected.size}</span> {selected.size === 1 ? 'category' : 'categories'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Icon icon={Check} className="mt-0.5 text-good-fg" />
                    <span className="text-fg">{(app.discoverySources || []).find((s) => s.id === source)?.label || humanize(source) + ' data'}</span>
                  </li>
                </ul>
                <div className="grid grid-cols-2 gap-4 border-t border-line pt-4">
                  <Stat label="API calls" value={summary.calls} />
                  <Stat label="Up to" value={summary.upTo} note="businesses before dedupe" />
                  <Stat label="Estimated cost" value={summary.cost} note={summary.costNote} className="col-span-2" />
                </div>
                <Button variant="primary" size="lg" block icon={Play} disabled={!ready || starting} loading={starting} onClick={start} className="mt-auto">
                  {starting ? 'Starting' : 'Start sweep'}
                </Button>
                {!ready ? <p className="-mt-2 text-center text-xs text-muted">{!area ? 'Pick an area first.' : 'Pick at least one category.'}</p> : null}
              </Card>
            </div>

            {shownRun && inFlight(shownRun) ? <LiveRun run={shownRun} onCancel={() => sweeps.cancel(shownRun.id)} /> : null}
            {shownRun && isFinished(shownRun) ? <FinishedRun run={shownRun} /> : null}
            {shownRun ? <Comparison run={shownRun} /> : null}

            <SweepHistory runs={runs} selectedId={shownRun?.id} onSelect={(r) => setViewRunId(r.id)} />
          </>
        )}
      </div>

      <ProviderPanel open={showProviders} onOpenChange={setShowProviders} />
    </Page>
  );
}
