import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { workspaceRequest as req } from '../api.js';
import { useToast } from '../ui/Toast.jsx';
import { InfoTip, Page } from '../ui/Surface.jsx';
import OpportunityPanel from '../components/OpportunityPanel.jsx';
import SearchPicker from '../components/SearchPicker.jsx';
import ServicePicker from '../components/ServicePicker.jsx';
import { SegmentedControl } from '../ui/Tabs.jsx';
import SellbirdPanel from '../features/sellbird/SellbirdPanel.jsx';
import MailMonitor from '../features/sellbird/MailMonitor.jsx';
import '../workspace.css';

export const object = (value) => {
  try {
    return typeof value === 'string' ? JSON.parse(value) || {} : value || {};
  } catch {
    return {};
  }
};
export const stamp = (value) =>
  value ? new Date(value).toLocaleString() : 'Unknown';
export const money = (value, fx = 90) =>
  `$${Number(value || 0).toFixed(2)} / ~₹${(Number(value || 0) * fx).toFixed(0)}`;
export const baseSearch = (workspace) => ({
  workspace,
  name:
    workspace === 'india'
      ? 'India opening radar'
      : 'International prospect search',
  countries: workspace === 'india' ? ['India'] : [],
  industries: [],
  services: [],
  companySizes: [],
  minimumValue: 0,
  currency: 'USD',
  signals: [],
  exclusions: [],
  locations: [],
  indiaSources: ['announcements', 'official'],
  freshnessDays: 30,
  depth: 'balanced',
  targetCandidates: 10,
  hardCap: 5,
  providers: {
    luna: true,
    gemini: true,
    brightdata: false,
    hunter: false,
    unlocker: false,
    crawl4ai: false,
  },
  actions: { notify: true, review: true, draft: false },
  context: '',
  allowProcurement: false,
  excludeKnown: true,
  refresh: false,
});

export default function OpportunityWorkspace({ workspace = 'foreign' }) {
  // Foreign Deals also holds Sellbird (email engine) and Mail (every cold email and reply).
  const [viewParams, setViewParams] = useSearchParams();
  const view = workspace === 'foreign' && ['sellbird', 'mail'].includes(viewParams.get('view')) ? viewParams.get('view') : 'search';
  const setView = (next) => setViewParams(next === 'search' ? {} : { view: next }, { replace: true });
  const toast = useToast(),
    navigate = useNavigate(),
    generation = useRef(0);
  const [config, setConfig] = useState(() => baseSearch(workspace));
  const [cap, setCap] = useState(null),
    [saved, setSaved] = useState([]),
    [selectedSearch, setSelectedSearch] = useState(null);
  const [estimate, setEstimate] = useState(null),
    [estimateError, setEstimateError] = useState(''),
    [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState([]),
    [runId, setRunId] = useState(null),
    [detail, setDetail] = useState(null);
  const [history, setHistory] = useState(false),
    [accounts, setAccounts] = useState([]),
    [selected, setSelected] = useState(null),
    [loadError, setLoadError] = useState('');
  const [moreCount, setMoreCount] = useState(25);
  const [filter, setFilter] = useState('all'),
    [watchIds, setWatchIds] = useState([]);
  const set = (key, value) => setConfig((c) => ({ ...c, [key]: value }));
  const locationCountries = JSON.stringify(
    workspace === 'india' ? ['India'] : config.countries,
  );
  const loadLocations = useCallback(
    async (q, signal) => {
      const params = new URLSearchParams({
        q,
        countries: JSON.parse(locationCountries).join('|'),
      });
      const result = await req('/locations?' + params, { signal });
      return result.options;
    },
    [locationCountries],
  );
  const load = useCallback(async () => {
    try {
      const [capabilities, searches, historyRuns, existing] = await Promise.all(
        [
          req('/capabilities'),
          req('/searches'),
          req('/runs?workspace=' + workspace),
          req('/accounts?workspace=' + workspace),
        ],
      );
      setCap(capabilities);
      setSaved(searches.searches.filter((s) => s.workspace === workspace));
      setRuns(historyRuns.runs);
      setAccounts(existing.accounts);
      setLoadError('');
      return historyRuns.runs;
    } catch (e) {
      setLoadError(e.message);
      return [];
    }
  }, [workspace]);
  useEffect(() => {
    setConfig(baseSearch(workspace));
    setSelectedSearch(null);
    setRunId(null);
    setDetail(null);
    setSelected(null);
    setHistory(false);
    load().then((rows) => {
      const active = rows.find((r) => ['queued', 'running'].includes(r.status));
      if (active) setRunId(active.id);
    });
  }, [workspace, load]);
  useEffect(() => {
    let live = true;
    setEstimate(null);
    const timer = setTimeout(
      () =>
        req('/estimate', { method: 'POST', body: config })
          .then((e) => {
            if (live) {
              setEstimate(e);
              setEstimateError('');
            }
          })
          .catch((e) => {
            if (live) setEstimateError(e.message);
          }),
      350,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [config]);
  useEffect(() => {
    if (!runId) return;
    const mine = ++generation.current;
    let timer;
    const poll = async () => {
      try {
        const d = await req('/runs/' + runId);
        if (generation.current !== mine) return;
        setDetail(d);
        if (['queued', 'running'].includes(d.run.status))
          timer = setTimeout(poll, 2500);
        else load();
      } catch (e) {
        if (generation.current === mine) {
          setLoadError(e.message);
          timer = setTimeout(poll, 8000);
        }
      }
    };
    poll();
    return () => {
      generation.current++;
      clearTimeout(timer);
    };
  }, [runId, load]);
  const save = async (update = false) => {
    setBusy(true);
    try {
      const r =
        update && selectedSearch
          ? await req('/searches/' + selectedSearch.id, {
              method: 'PATCH',
              body: { config, version: selectedSearch.version },
            })
          : await req('/searches', { method: 'POST', body: { config } });
      setSelectedSearch(r.search);
      await load();
      toast.success(
        'Search saved. Monitors keep their own configuration snapshot.',
      );
      return r.search;
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const prepareMore = (count) => {
    const previous = object(detail?.run.config_json);
    setConfig({
      ...baseSearch(workspace),
      ...previous,
      targetCandidates: count,
      excludeKnown: true,
      refresh: false,
      refreshEvidence: false,
    });
    setSelectedSearch(null);
    setRunId(null);
    setDetail(null);
    setHistory(false);
    document
      .getElementById('ws-search-config')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast.success(
      'Additional search prepared. Review the target and budget, then start.',
    );
  };
  const start = async () => {
    setBusy(true);
    try {
      const r = await req('/runs', { method: 'POST', body: { config } });
      setHistory(false);
      setDetail(null);
      setRunId(r.run.id);
      toast.success('Search queued. Progress appears below.');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const monitor = async () => {
    const s = await save(!!selectedSearch);
    if (s) navigate('/monitoring?search=' + s.id);
  };
  const active = detail && ['queued', 'running'].includes(detail.run.status);
  const results = history ? accounts : detail?.results || [];
  const visible = results.filter(
    (a) =>
      filter === 'all' ||
      (filter === 'fit'
        ? object(a.assessment || a.metadata?.assessment).qualified
        : a.warmth_state === filter),
  );
  const toggle = (name, value) =>
    setConfig((c) => ({ ...c, providers: { ...c.providers, [name]: value } }));
  const fx = cap?.usdInr || 90;
  return (
    <Page wide className="ws-main">
      <div className="ws-heading">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1>{workspace === 'india' ? 'India Monitor' : 'Foreign Deals'}</h1>
          <InfoTip
            label={workspace === 'india' ? 'About India Monitor' : 'About Foreign Deals'}
            content={
              workspace === 'india'
                ? 'Find dated openings, expansions and requests from Indian public sources.'
                : 'Find companies that fit. Understand the need. Review before outreach.'
            }
          />
        </div>
        <div className="ws-actions">
          <Link className="btn" to="/monitoring">
            Monitoring Station
          </Link>
          {workspace === 'foreign' && (
            <Link className="btn ghost" to="/foreign-deals/archive">
              Legacy archive
            </Link>
          )}
        </div>
      </div>
      {workspace === 'foreign' && (
        <SegmentedControl
          className="mb-4"
          value={view}
          onChange={setView}
          label="Foreign Deals view"
          options={[
            { value: 'search', label: 'Search', title: 'Find companies that fit' },
            { value: 'sellbird', label: 'Sellbird', title: 'Companies abroad Sellbird finds, scores and emails' },
            { value: 'mail', label: 'Mail', title: 'Every cold email and reply: approve, see what went out, read answers' },
          ]}
        />
      )}
      {view === 'sellbird' && <SellbirdPanel />}
      {view === 'mail' && <MailMonitor />}
      {view === 'search' && (<>
      {loadError && (
        <div className="ws-alert" role="alert">
          {loadError}{' '}
          <button className="btn sm" onClick={load}>
            Retry
          </button>
        </div>
      )}
      <div className="ws-layout">
        <section
          className="ws-surface"
          aria-label="Search configuration"
          id="ws-search-config"
        >
          <div className="ws-section-head">
            <h2>
              {workspace === 'india'
                ? 'Configure an India scan'
                : 'Your ideal customer'}
            </h2>
            <span className="muted small">Saved settings, live evidence</span>
          </div>
          <div className="ws-presets">
            <label>
              Saved search
              <select
                value={selectedSearch?.id || ''}
                onChange={(e) => {
                  const s = saved.find((s) => s.id === e.target.value);
                  setSelectedSearch(s || null);
                  if (s) setConfig(object(s.config));
                }}
              >
                <option value="">New search</option>
                {saved.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · v{s.version}
                  </option>
                ))}
              </select>
            </label>
            {(cap?.templates || []).some(
              (t) => (t.workspace || 'foreign') === workspace,
            ) && (
              <label>
                Start from a template
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const t = cap?.templates.filter(
                      (t) => (t.workspace || 'foreign') === workspace,
                    )[Number(e.target.value)];
                    if (t) {
                      setConfig((c) => ({
                        ...baseSearch(workspace),
                        ...t,
                        name: t.name,
                        providers: c.providers,
                        hardCap: c.hardCap,
                      }));
                      setSelectedSearch(null);
                    }
                  }}
                >
                  <option value="">Choose a template</option>
                  {cap?.templates
                    .filter((t) => (t.workspace || 'foreign') === workspace)
                    .map((t, i) => (
                      <option value={i} key={t.name}>
                        {t.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
          <div className="ws-fields">
            <label className="ws-field">
              <span>Search name</span>
              <input
                value={config.name}
                onChange={(e) => set('name', e.target.value)}
                maxLength={150}
              />
            </label>
            {workspace === 'foreign' && (
              <SearchPicker
                label="Target countries"
                hint="Leave empty for any country. Common markets come first, followed by the alphabetical list."
                value={config.countries}
                onChange={(v) => set('countries', v)}
                options={cap?.searchOptions?.countries}
                placeholder="Search suggestions or add your own…"
              />
            )}
            <SearchPicker
              label={
                workspace === 'india'
                  ? 'Cities / states'
                  : 'Cities / regions (optional)'
              }
              value={config.locations}
              onChange={(v) => set('locations', v)}
              loadOptions={loadLocations}
              placeholder={
                workspace === 'india'
                  ? 'Search Mumbai, Pune, Maharashtra…'
                  : 'Search cities in your target countries…'
              }
              hint="Select a place or type a neighbourhood and press Enter. Leave empty for country-wide discovery."
              attribution={
                <small className="ws-picker-attribution">
                  City suggestions:{' '}
                  <a
                    href="https://www.geonames.org/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GeoNames
                  </a>
                  . Custom locations are welcome.
                </small>
              }
            />
            <SearchPicker
              label="Industries"
              value={config.industries}
              onChange={(v) => set('industries', v)}
              options={cap?.industries}
              placeholder="Browse sectors or search an industry…"
              hint="Leave empty for any industry. Choose a starting sector or add your own."
            />
            <ServicePicker
              value={config.services}
              onChange={(v) => set('services', v)}
              options={cap?.searchOptions?.services}
              groups={cap?.searchOptions?.serviceGroups}
            />
            <SearchPicker
              label="Company sizes"
              value={config.companySizes}
              onChange={(v) => set('companySizes', v)}
              options={cap?.searchOptions?.companySizes}
              placeholder="Search suggestions or add your own…"
              hint="Leave empty for any size. Unknown company size remains unconfirmed."
            />
            <label className="ws-field">
              <span>Minimum desired project value (USD, optional)</span>
              <input
                type="number"
                min="0"
                value={config.minimumValue}
                onChange={(e) => set('minimumValue', Number(e.target.value))}
              />
              <small>
                Use 0 for no minimum. This is your sales target, not a
                buyer-disclosed budget.
              </small>
            </label>
            <SearchPicker
              label={workspace === 'india' ? 'Event types' : 'Buying signals'}
              hint="Leave empty for any event. An event alone does not confirm buying intent."
              value={config.signals}
              onChange={(v) => set('signals', v)}
              options={cap?.searchOptions?.signals}
              placeholder="Search suggestions or add your own…"
            />
            <SearchPicker
              label="Exclude"
              hint="Leave empty for no additional exclusions. Evidence and qualification rules still apply."
              value={config.exclusions}
              onChange={(v) => set('exclusions', v)}
              options={cap?.searchOptions?.exclusions}
              placeholder="Search suggestions or add your own…"
            />
          </div>
          {workspace === 'india' && (
            <fieldset className="ws-provider-list">
              <legend>Indian sources</legend>
              <p className="muted small">
                Leave all unselected to include all available sources.
                Unconfigured sources remain unavailable.
              </p>
              {cap?.indiaSources.map((s) => (
                <label className="ws-toggle" key={s.id}>
                  <input
                    type="checkbox"
                    disabled={!s.available}
                    checked={config.indiaSources.includes(s.id)}
                    onChange={(e) =>
                      set(
                        'indiaSources',
                        e.target.checked
                          ? [...config.indiaSources, s.id]
                          : config.indiaSources.filter((x) => x !== s.id),
                      )
                    }
                  />
                  <span>
                    <strong>{s.name}</strong>
                    <small>{s.description}</small>
                  </span>
                  <span className="badge">
                    {s.available ? 'Search-indexed' : 'Not configured'}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <label className="ws-field ws-context">
            <span>Additional instructions</span>
            <textarea
              rows={2}
              maxLength={1500}
              value={config.context}
              onChange={(e) => set('context', e.target.value)}
              placeholder="Describe the buyer and the problem you can solve."
            />
          </label>
          <div className="ws-divider" />
          <div className="ws-section-head">
            <h2>Search depth</h2>
            <div className="ws-segment">
              {['quick', 'balanced', 'deep'].map((d) => (
                <button
                  type="button"
                  className={config.depth === d ? 'selected' : ''}
                  key={d}
                  aria-pressed={config.depth === d}
                  onClick={() =>
                    setConfig((c) => ({
                      ...c,
                      depth: d,
                      targetCandidates: Math.min(c.targetCandidates, 100),
                    }))
                  }
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <p className="muted small">
            {config.depth === 'quick'
              ? 'One pass from each enabled search provider. One page per company.'
              : config.depth === 'deep'
                ? 'Discovery works toward your company target, with up to four pages and extra research per company.'
                : 'Discovery works toward your company target, with up to two pages per company.'}{' '}
            Results are assessed against your ICP together.
          </p>
          <label className="ws-toggle">
            <input
              type="checkbox"
              checked={config.excludeKnown !== false}
              onChange={(e) => set('excludeKnown', e.target.checked)}
            />
            <span>
              <strong>Find new companies only</strong>
              <small>
                Exclude saved companies before research. Turn off to revisit
                companies and reuse cached assessments.
              </small>
            </span>
          </label>
          <label className="ws-toggle">
            <input
              type="checkbox"
              checked={!config.refresh && !config.refreshEvidence}
              onChange={(e) =>
                setConfig((c) => ({
                  ...c,
                  refresh: !e.target.checked,
                  refreshEvidence: !e.target.checked,
                }))
              }
            />
            <span>
              <strong>Reuse cached evidence and assessments</strong>
              <small>
                Website evidence is reusable for 24 hours. Assessments are
                reused when settings and evidence match. Discovery still
                searches again; the first run has no saved results to reuse.
              </small>
            </span>
          </label>
          <fieldset className="ws-provider-list">
            <legend>Discovery and enrichment</legend>
            <p className="muted small">
              Optional services also require admin enablement in{' '}
              <Link to="/settings">Settings</Link>. Turning a run toggle off
              makes no calls to that adapter.
            </p>
            {[
              [
                'luna',
                'Luna discovery',
                'Independent web search. Gemini contributes alongside it.',
              ],
              [
                'gemini',
                'Gemini discovery',
                'Grounded search with exponential cooldown and model fallback.',
              ],
              [
                'brightdata',
                'Bright Data SERP',
                'Optional additional searches. Off by default.',
              ],
              [
                'hunter',
                'Hunter contact lookup',
                'Optional, only after qualification. One business email per company.',
              ],
              [
                'javascript',
                'Local JavaScript renderer',
                'Optional sandboxed Chromium for JS-only pages, never CAPTCHA solving.',
              ],
              [
                'unlocker',
                'Managed fetch fallback',
                'Optional Bright Data Unlocker when permitted direct fetch fails.',
              ],
              [
                'crawl4ai',
                'Crawl4AI extraction',
                'Optional self-hosted service. No effect unless configured.',
              ],
            ].map(([key, title, hint]) => (
              <label className="ws-toggle" key={key}>
                <input
                  type="checkbox"
                  checked={!!config.providers[key]}
                  disabled={cap && !cap.adapters[key]?.configured}
                  onChange={(e) => toggle(key, e.target.checked)}
                />
                <span>
                  <strong>{title}</strong>
                  <small>{hint}</small>
                </span>
                <span className="badge">
                  {cap?.adapters[key]?.configured
                    ? config.providers[key]
                      ? 'Selected'
                      : 'Off'
                    : 'Not configured'}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="ws-fields ws-limits">
            <label className="ws-field">
              <span>New companies to assess (1-100)</span>
              <input
                type="number"
                min="1"
                max="100"
                value={config.targetCandidates}
                onChange={(e) =>
                  set('targetCandidates', Number(e.target.value))
                }
              />
            </label>
            <div className="ws-field">
              <small>
                A ceiling, not a guaranteed yield. Discovery uses batches of up
                to 25; the budget still applies.
              </small>
              <label htmlFor="ws-run-allowance">
                Run allowance (USD, optional)
              </label>
              <label className="ws-toggle">
                <input
                  type="checkbox"
                  checked={config.hardCap === null}
                  onChange={(e) => set('hardCap', e.target.checked ? null : 5)}
                />
                No per-run cap
              </label>
              <input
                id="ws-run-allowance"
                type="number"
                min="0.1"
                step="0.01"
                max="1000"
                value={config.hardCap ?? ''}
                disabled={config.hardCap === null}
                onChange={(e) => set('hardCap', Number(e.target.value))}
              />
            </div>
            <label className="ws-field">
              <span>Event freshness (days)</span>
              <input
                type="number"
                min="1"
                max="365"
                value={config.freshnessDays}
                onChange={(e) => set('freshnessDays', Number(e.target.value))}
              />
            </label>
          </div>
          <label className="ws-check">
            <input
              type="checkbox"
              checked={config.allowProcurement}
              onChange={(e) => set('allowProcurement', e.target.checked)}
            />{' '}
            Include public procurement (eligibility must be checked)
          </label>
          <label className="ws-check">
            <input
              type="checkbox"
              checked={config.actions.draft}
              onChange={(e) =>
                set('actions', { ...config.actions, draft: e.target.checked })
              }
            />{' '}
            Save outreach drafts for qualified prospects. Human approval
            required.
          </label>
          <div className="ws-cost">
            <div>
              <span className="muted small">Planning reservation</span>
              <strong>
                {estimate
                  ? money(estimate.expected, fx)
                  : 'Checking configuration…'}
              </strong>
              <small>{estimateError || estimate?.note}</small>
            </div>
            <div>
              <span className="muted small">Stop new work at</span>
              <strong>
                {config.hardCap === null
                  ? 'No per-run cap'
                  : money(config.hardCap, fx)}
              </strong>
              <small>
                Workspace and provider limits still apply. In-flight requests
                may finish.
              </small>
            </div>
          </div>
          <div className="ws-actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() => save(!!selectedSearch)}
            >
              {selectedSearch ? 'Update saved search' : 'Save search'}
            </button>
            <button className="btn" disabled={busy} onClick={monitor}>
              Create monitor
            </button>
            <button
              className="btn primary"
              disabled={busy || active || !estimate}
              onClick={start}
            >
              {busy ? 'Working…' : active ? 'Search running' : 'Start search'}
            </button>
          </div>
        </section>
        <aside className="ws-summary">
          <section className="ws-surface">
            <h2>What happens next</h2>
            <ol className="ws-waterfall">
              <li>
                <strong>Discover</strong>
                <span>
                  Enabled providers search both matching companies and current
                  buying signals.
                </span>
              </li>
              <li>
                <strong>Resolve identities</strong>
                <span>
                  Code checks exact matches. Luna reviews ambiguous duplicates.
                </span>
              </li>
              <li>
                <strong>Read the evidence</strong>
                <span>
                  Public websites and existing audits establish what is actually
                  observable.
                </span>
              </li>
              <li>
                <strong>Qualify and prepare</strong>
                <span>
                  Fit, intent, service suggestion, brief and message are
                  generated together.
                </span>
              </li>
              <li>
                <strong>You decide</strong>
                <span>
                  Review the source and contact route. Assign to the existing
                  sales board.
                </span>
              </li>
            </ol>
          </section>
          <section className="ws-surface">
            <h2>Evidence over volume</h2>
            <p className="muted">
              A matching company is a prospect. A recent buyer request is
              stronger intent. Neither guarantees a sale.
            </p>
            <p className="small muted">
              No generated phone numbers, buyer budgets or review counts.
              CAPTCHA-blocked pages remain visible as blocked.
            </p>
          </section>
        </aside>
      </div>
      <section className="ws-surface ws-results">
        <div className="ws-section-head">
          <div>
            <h2>{history ? 'Saved accounts' : 'This search'}</h2>
            <p className="muted small">
              {history
                ? 'Historical accounts, clearly separate from the current run.'
                : runId
                  ? `Run ${runId} · ${detail?.run.status || 'loading'}`
                  : 'Start a search to see its results and evidence.'}
            </p>
          </div>
          <div className="ws-actions">
            <button className="btn sm" onClick={() => setHistory(!history)}>
              {history ? 'Show current run' : 'Show saved accounts'}
            </button>
            {active && (
              <button
                className="btn sm"
                onClick={async () => {
                  try {
                    await api.cancelLeadRun(runId);
                    toast.info(
                      'Stopping new work. In-flight requests may finish.',
                    );
                  } catch (e) {
                    toast.error(e);
                  }
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </div>
        {detail && !history && !active && (
          <div className="ws-actions">
            <button className="btn" onClick={() => prepareMore(1)}>
              Find 1 more
            </button>
            <label className="ws-field">
              <span>Additional new companies</span>
              <input
                type="number"
                min="1"
                max="100"
                value={moreCount}
                onChange={(e) => setMoreCount(Number(e.target.value))}
              />
            </label>
            {[25, 50, 100].map((n) => (
              <button
                className="btn sm"
                key={n}
                onClick={() => setMoreCount(n)}
              >
                {n}
              </button>
            ))}
            <button
              className="btn"
              disabled={
                !Number.isInteger(moreCount) || moreCount < 1 || moreCount > 100
              }
              onClick={() => prepareMore(moreCount)}
            >
              Find {moreCount || ''} more
            </button>
            <small className="muted">
              Keeps your filters and excludes saved companies. Review the
              allowance before starting a new paid search.
            </small>
          </div>
        )}
        {detail && !history && (
          <div className="ws-run-summary">
            <span>
              Status <strong>{detail.run.status}</strong>
            </span>
            <span>
              Saved accounts <strong>{detail.results.length}</strong>
            </span>
            <span>
              Priced usage estimate{' '}
              <strong>
                {Number(detail.run.actual_cost) === 0 && detail.unpriced > 0
                  ? 'Not yet priced'
                  : money(detail.run.actual_cost, fx)}
              </strong>
            </span>
            <span>
              Budget exposure (includes holds){' '}
              <strong>{money(detail.exposure, fx)}</strong>
            </span>
            <span>
              Unpriced requests <strong>{detail.unpriced}</strong>
            </span>
            <span>
              Website cache hits{' '}
              <strong>
                {
                  detail.events.filter(
                    (e) => e.message === 'Cached website evidence reused',
                  ).length
                }
              </strong>
            </span>
            <span>
              Assessment reused{' '}
              <strong>
                {detail.events.some((e) => e.stage === 'cache') ? 'Yes' : 'No'}
              </strong>
            </span>
          </div>
        )}
        {detail && !history && detail.unpriced > 0 && (
          <p className="muted small" role="status">
            Unpriced requests retain a safety allowance. The held amount is not
            measured spend or a provider invoice. Check your provider dashboard
            for billed usage; configure a verified model rate card for in-app
            estimates.
          </p>
        )}
        {!history && detail?.run.status === 'failed' && (
          <div className="ws-alert" role="alert">
            {object(detail.run.stats_json).error ||
              'Search failed. See activity below.'}
          </div>
        )}
        <div className="ws-actions">
          <button
            className="btn sm"
            disabled={!watchIds.length}
            onClick={() =>
              navigate(
                '/monitoring?accounts=' +
                  watchIds.map(encodeURIComponent).join(','),
              )
            }
          >
            Watch selected ({watchIds.length}/12)
          </button>
        </div>
        <div className="ws-segment ws-filter">
          {[
            ['all', 'All'],
            ['fit', 'Fit prospects'],
            ['Warm', 'Warm'],
            ['PreWarm', 'Pre-warm'],
            ['Cold', 'Cold'],
          ].map(([k, l]) => (
            <button
              key={k}
              className={filter === k ? 'selected' : ''}
              onClick={() => setFilter(k)}
            >
              {l}
            </button>
          ))}
        </div>
        {visible.length ? (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Company</th>
                  <th>Why now</th>
                  <th>Service</th>
                  <th>Fit / intent</th>
                  <th>Fit / need</th>
                  <th>Next step</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((a) => {
                  const assessment = object(
                    a.assessment || a.metadata?.assessment,
                  );
                  return (
                    <tr key={a.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={'Watch ' + a.canonical_name}
                          checked={watchIds.includes(a.id)}
                          disabled={
                            !watchIds.includes(a.id) && watchIds.length >= 12
                          }
                          onChange={(e) =>
                            setWatchIds((ids) =>
                              e.target.checked
                                ? [...ids, a.id]
                                : ids.filter((id) => id !== a.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <button
                          className="ws-link"
                          onClick={() => setSelected(a.id)}
                        >
                          {a.canonical_name}
                        </button>
                        <small>
                          {a.country} · {a.sector}
                        </small>
                      </td>
                      <td>
                        {a.why_now || 'Unconfirmed'}
                        <small>
                          {assessment.sourcePublishedAt
                            ? 'Source date: ' +
                              stamp(assessment.sourcePublishedAt)
                            : 'Source date unknown'}
                        </small>
                      </td>
                      <td>
                        {object(object(a.metadata).assessment).demonstratedNeed
                          ? a.recommended_service
                          : 'No qualified pitch'}
                      </td>
                      <td>
                        <span
                          className={
                            'ws-status ' + a.warmth_state.toLowerCase()
                          }
                        >
                          {a.warmth_state}
                        </span>
                        <small>
                          {assessment.explicitIntent
                            ? 'Quoted buyer request'
                            : 'Purchase intent unconfirmed'}
                        </small>
                      </td>
                      <td>
                        {a.fit_score}/100 fit
                        <small>
                          {object(object(a.metadata).assessment)
                            .demonstratedNeed
                            ? 'Need evidenced'
                            : 'Need unconfirmed'}
                        </small>
                      </td>
                      <td>
                        <button
                          className="btn sm"
                          onClick={() => setSelected(a.id)}
                        >
                          Review evidence
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ws-empty">
            <strong>
              {active ? 'Search in progress' : 'No results in this view'}
            </strong>
            <p>
              {active
                ? 'Provider requests can take several minutes. The timeline shows which stage is working.'
                : 'Nothing is filled with sample companies. Start a scan or select another view.'}
            </p>
          </div>
        )}
        {detail && !history && (
          <details
            className="ws-timeline"
            open={active || detail.run.status === 'failed'}
          >
            <summary>
              Activity and provider requests ({detail.events.length})
            </summary>
            <ol>
              {detail.events.map((e) => (
                <li key={e.id}>
                  <time>{stamp(e.created_at)}</time>
                  <span className="badge">{e.stage}</span>
                  <span>{e.message}</span>
                </li>
              ))}
            </ol>
            <h3>Usage ledger</h3>
            {detail.usage.map((u) => (
              <div className="ws-ledger" key={u.id}>
                <span>
                  {u.provider_id} · {u.stage}
                  <small className="ws-ledger-tokens">
                    Input: {object(u.metadata).tokens_in ?? 'unreported'} ·
                    Output: {object(u.metadata).tokens_out ?? 'unreported'} ·
                    Cached input:{' '}
                    {object(u.metadata).cached_input_tokens ?? 'unreported'}
                  </small>
                </span>
                <span>
                  {u.actual_cost === null
                    ? 'Held allowance, actual cost unknown'
                    : 'Reference estimate'}{' '}
                  · {money(u.actual_cost ?? u.unit_price, fx)}
                </span>
              </div>
            ))}
          </details>
        )}
      </section>
      <section className="ws-surface">
        <h2>Recent searches</h2>
        {runs.length ? (
          <div className="ws-run-list">
            {runs.map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  setRunId(r.id);
                  setHistory(false);
                }}
              >
                <span>
                  {object(r.config_json).name}
                  <small>{stamp(r.created_at)}</small>
                </span>
                <span>
                  {r.status} · {r.candidates_found} findings
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">
            Your completed and failed runs will appear here.
          </p>
        )}
      </section>
      {selected && (
        <OpportunityPanel
          id={selected}
          onClose={() => setSelected(null)}
          onRun={(id) => {
            setRunId(id);
            setHistory(false);
            setSelected(null);
          }}
        />
      )}
      </>)}
    </Page>
  );
}
