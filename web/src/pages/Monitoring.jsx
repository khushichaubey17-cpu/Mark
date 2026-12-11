import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { workspaceRequest as req } from '../api.js';
import { useToast } from '../ui/Toast.jsx';
import { InfoTip, Page } from '../ui/Surface.jsx';
import { baseSearch, money, object, stamp } from './OpportunityWorkspace.jsx';
import '../workspace.css';

const zoned = (time, zone) => {
  try {
    return new Date(time).toLocaleString(undefined, { timeZone: zone });
  } catch {
    return 'Invalid timezone';
  }
};
export default function Monitoring() {
  const toast = useToast(),
    [params] = useSearchParams();
  const [data, setData] = useState(null),
    [searches, setSearches] = useState([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null),
    [showForm, setShowForm] = useState(false),
    [source, setSource] = useState(params.get('search') || '');
  const [name, setName] = useState(''),
    [cron, setCron] = useState('0 9 * * 1-5'),
    [timezone, setTimezone] = useState('Asia/Kolkata');
  const [daily, setDaily] = useState(5),
    [monthly, setMonthly] = useState(25),
    [preview, setPreview] = useState([]);
  const [actions, setActions] = useState({
      notify: true,
      review: true,
      draft: false,
    }),
    [snapshot, setSnapshot] = useState(null);
  const [policyDaily, setPolicyDaily] = useState(10),
    [policyMonthly, setPolicyMonthly] = useState(50);
  const [selectedRun, setSelectedRun] = useState(null);
  const load = useCallback(async () => {
    try {
      const [d, s] = await Promise.all([req('/monitors'), req('/searches')]);
      setData(d);
      setSearches(s.searches);
      setError('');
      setPolicyDaily(Number(d.policy?.daily_cap || 10));
      setPolicyMonthly(Number(d.policy?.monthly_cap || 50));
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    if (params.get('search')) {
      setSource(params.get('search'));
      setShowForm(true);
    }
    if (params.get('accounts')) {
      const ids = [...new Set(params.get('accounts').split(','))].slice(0, 12);
      Promise.all(ids.map((id) => req('/accounts/' + encodeURIComponent(id))))
        .then((accounts) => {
          const name = 'Watchlist: ' + accounts.length + ' companies';
          setSnapshot({
            ...baseSearch('accounts'),
            workspace: 'accounts',
            accountIds: ids,
            targetCandidates: ids.length,
            countries: [...new Set(accounts.map((a) => a.country))],
            name,
          });
          setName(name);
          setShowForm(true);
        })
        .catch((e) => toast.error(e));
    }
    if (params.get('account'))
      req('/accounts/' + params.get('account'))
        .then((a) => {
          setSnapshot({
            ...baseSearch('accounts'),
            workspace: 'accounts',
            accountIds: [a.id],
            targetCandidates: 1,
            name: 'Watch: ' + a.canonical_name,
          });
          setName('Watch: ' + a.canonical_name);
          setShowForm(true);
        })
        .catch((e) => toast.error(e));
  }, [params]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        req('/schedule-preview', { method: 'POST', body: { cron, timezone } })
          .then((r) => {
            if (live) setPreview(r.times);
          })
          .catch(() => {
            if (live) setPreview([]);
          }),
      300,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [cron, timezone]);
  useEffect(() => {
    if (!selectedRun) return;
    let live = true,
      timer;
    const poll = async () => {
      try {
        const d = await req('/runs/' + selectedRun.id);
        if (live) {
          setSelectedRun(d);
          if (['queued', 'running'].includes(d.run.status))
            timer = setTimeout(poll, 3000);
        }
      } catch (e) {
        if (live) setError(e.message);
      }
    };
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [selectedRun?.id]);
  const action = async (fn) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const selected = searches.find((s) => s.id === source),
    config = snapshot || (selected ? object(selected.config) : null);
  const save = () =>
    action(async () => {
      if (!config)
        throw new Error('Choose a saved search or watch a company first.');
      await req(editing ? '/monitors/' + editing : '/monitors', {
        method: editing ? 'PATCH' : 'POST',
        body: {
          name: name || selected?.name || config.name,
          searchId: snapshot ? undefined : source,
          config: { ...config, actions },
          cron,
          timezone,
          dailyCap: Number(daily),
          monthlyCap: Number(monthly),
          status: 'active',
        },
      });
      toast.success(
        'Monitor activated. It will run at the displayed schedule.',
      );
      setShowForm(false);
      setEditing(null);
      setSnapshot(null);
    });
  const edit = (m) => {
    const c = object(m.config);
    setEditing(m.id);
    setSnapshot(c);
    setName(m.name);
    setCron(m.cron);
    setTimezone(m.timezone);
    setDaily(Number(m.daily_cap));
    setMonthly(Number(m.monthly_cap));
    setActions(c.actions);
    setShowForm(true);
  };
  return (
    <Page wide className="ws-main">
      <div className="ws-heading">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1>Monitoring</h1>
          <InfoTip label="About Monitoring" content="Saved searches, recurring checks, budgets and what happens next." />
        </div>
        <div className="ws-actions">
          <button
            className="btn"
            disabled={busy || !data}
            onClick={() =>
              action(async () => {
                await req('/policy', {
                  method: 'PATCH',
                  body: { paused: !data.policy?.paused },
                });
                toast.info(
                  data.policy?.paused
                    ? 'Workspace discovery resumed.'
                    : 'Workspace runs stopped. In-flight requests may finish.',
                );
              })
            }
          >
            {data?.policy?.paused
              ? 'Resume workspaces'
              : 'Pause all workspaces'}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setEditing(null);
              setSnapshot(null);
              setShowForm(true);
            }}
          >
            Create monitor
          </button>
        </div>
      </div>
      {error && (
        <div className="ws-alert" role="alert">
          {error}{' '}
          <button className="btn sm" onClick={load}>
            Retry
          </button>
        </div>
      )}
      {data?.policy?.paused && (
        <div className="ws-alert">
          Workspace discovery is paused. No new paid stages will start. Existing
          local Discovery is managed separately.
        </div>
      )}
      <div className="ws-stats">
        <div>
          <span>Active monitors</span>
          <strong>
            {data?.monitors.filter((m) => m.status === 'active').length || 0}
          </strong>
        </div>
        <div>
          <span>Paused monitors</span>
          <strong>
            {data?.monitors.filter((m) => m.status !== 'active').length || 0}
          </strong>
        </div>
        <div>
          <span>30-day monitor exposure</span>
          <strong>
            {money(data?.monitors.reduce((n, m) => n + m.exposure, 0))}
          </strong>
        </div>
        <div>
          <span>Recent notifications</span>
          <strong>{data?.notifications.length || 0}</strong>
        </div>
      </div>
      {showForm && (
        <section className="ws-surface">
          <div className="ws-section-head">
            <h2>{editing ? 'Edit monitor' : 'Create monitor'}</h2>
            <button
              className="btn"
              onClick={() => {
                setShowForm(false);
                setSnapshot(null);
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
          <div className="ws-fields">
            <label className="ws-field">
              <span>Saved search</span>
              <select
                value={source}
                disabled={!!snapshot}
                onChange={(e) => {
                  setSource(e.target.value);
                  const s = searches.find((s) => s.id === e.target.value);
                  if (s) {
                    setName(s.name);
                    setActions(object(s.config).actions);
                  }
                }}
              >
                <option value="">Choose a saved ICP / India scan</option>
                {searches.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.workspace}
                  </option>
                ))}
              </select>
              <small>
                {snapshot
                  ? 'Uses this company / monitor configuration snapshot.'
                  : 'Save a search in Foreign Deals or India Monitor first.'}
              </small>
            </label>
            <label className="ws-field">
              <span>Monitor name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={150}
              />
            </label>
            <label className="ws-field">
              <span>Cron schedule</span>
              <input
                value={cron}
                onChange={(e) => {
                  setPreview([]);
                  setCron(e.target.value);
                }}
                placeholder="0 9 * * 1-5"
              />
              <small>Five fields. Hourly or less frequently.</small>
            </label>
            <label className="ws-field">
              <span>IANA timezone</span>
              <input
                value={timezone}
                onChange={(e) => {
                  setPreview([]);
                  setTimezone(e.target.value);
                }}
                list="timezones"
              />
              <datalist id="timezones">
                {[
                  'Asia/Kolkata',
                  'Europe/London',
                  'America/New_York',
                  'America/Los_Angeles',
                  'Australia/Sydney',
                  'UTC',
                ].map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
            <label className="ws-field">
              <span>Rolling 24-hour allowance (USD)</span>
              <input
                type="number"
                min="0.1"
                max="1000"
                value={daily}
                onChange={(e) => setDaily(e.target.value)}
              />
            </label>
            <label className="ws-field">
              <span>Rolling 30-day allowance (USD)</span>
              <input
                type="number"
                min="0.1"
                max="1000"
                value={monthly}
                onChange={(e) => setMonthly(e.target.value)}
              />
            </label>
          </div>
          <fieldset className="ws-provider-list">
            <legend>When findings arrive</legend>
            {[
              ['notify', 'In-app notification'],
              ['review', 'Add fit prospects to Review Queue'],
              ['draft', 'Save an outreach draft for human approval'],
            ].map(([key, label]) => (
              <label className="ws-check" key={key}>
                <input
                  type="checkbox"
                  checked={!!actions[key]}
                  onChange={(e) =>
                    setActions((a) => ({ ...a, [key]: e.target.checked }))
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="ws-callout">
            <strong>Upcoming runs in {timezone}</strong>
            {preview.length ? (
              <ul>
                {preview.map((t) => (
                  <li key={t}>{zoned(t, timezone)}</li>
                ))}
              </ul>
            ) : (
              <p role="alert">Enter a valid cron expression and timezone.</p>
            )}
            <p className="muted small">
              Settings are saved as a snapshot. Company records are updated
              without duplicating identity. New evidence can adjust warmth; no
              messages are sent.
            </p>
            {config && (
              <p>
                Providers:{' '}
                {Object.entries(config.providers || {})
                  .filter(([, enabled]) => enabled)
                  .map(([key]) => key)
                  .join(', ')}{' '}
                · {config.depth} · run allowance {money(config.hardCap)}
              </p>
            )}
          </div>
          <button
            className="btn primary"
            disabled={busy || !preview.length || !config}
            onClick={save}
          >
            Activate monitor
          </button>
        </section>
      )}
      <div className="ws-layout">
        <section className="ws-surface">
          <div className="ws-section-head">
            <h2>Scheduled monitors</h2>
            <span className="muted small">
              Missed ticks coalesce into one run.
            </span>
          </div>
          {data?.monitors.length ? (
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Monitor</th>
                    <th>Schedule</th>
                    <th>Next run</th>
                    <th>Last result</th>
                    <th>30-day exposure</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.monitors.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.name}</strong>
                        <small>{m.status}</small>
                        {m.last_error && (
                          <small className="ws-error">{m.last_error}</small>
                        )}
                      </td>
                      <td>
                        <code>{m.cron}</code>
                        <small>{m.timezone}</small>
                      </td>
                      <td>
                        {m.status === 'active'
                          ? zoned(m.next_run_at, m.timezone)
                          : 'Paused'}
                      </td>
                      <td>
                        {m.lastRun ? (
                          <button
                            className="ws-link"
                            onClick={() => setSelectedRun({ id: m.lastRun.id })}
                          >
                            {m.lastRun.status} · {m.lastRun.candidates_found}{' '}
                            findings
                          </button>
                        ) : (
                          'Not run yet'
                        )}
                      </td>
                      <td>
                        {money(m.exposure)}
                        <small>Cap ${Number(m.monthly_cap).toFixed(2)}</small>
                      </td>
                      <td>
                        <div className="ws-actions">
                          <button
                            className="btn sm"
                            disabled={busy}
                            onClick={() => edit(m)}
                          >
                            Edit
                          </button>
                          <button
                            className="btn sm"
                            disabled={busy}
                            onClick={() =>
                              action(() =>
                                req('/monitors/' + m.id, {
                                  method: 'PATCH',
                                  body: {
                                    status:
                                      m.status === 'active'
                                        ? 'paused'
                                        : 'active',
                                  },
                                }),
                              )
                            }
                          >
                            {m.status === 'active' ? 'Pause' : 'Resume'}
                          </button>
                          <button
                            className="btn sm"
                            disabled={busy || m.status !== 'active'}
                            onClick={() =>
                              action(async () => {
                                const r = await req(
                                  '/monitors/' + m.id + '/run',
                                  { method: 'POST' },
                                );
                                setSelectedRun({ id: r.run.id });
                                toast.success('Monitor run queued.');
                              })
                            }
                          >
                            Run now
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ws-empty">
              <strong>No recurring monitors yet</strong>
              <p>
                Create a saved search or watch a company, then choose its
                schedule and actions.
              </p>
              <Link className="btn" to="/foreign-deals">
                Build an ICP search
              </Link>
            </div>
          )}
        </section>
        <aside>
          <section className="ws-surface">
            <h2>Workspace budgets</h2>
            <p className="muted small">
              Includes known costs and retained reservations across all
              workspace runs. Rolling windows prevent resetting spend by
              changing timezone.
            </p>
            <label className="ws-field">
              <span>24-hour cap (USD)</span>
              <input
                type="number"
                min="0.1"
                max="1000"
                value={policyDaily}
                onChange={(e) => setPolicyDaily(e.target.value)}
              />
            </label>
            <label className="ws-field">
              <span>30-day cap (USD)</span>
              <input
                type="number"
                min="0.1"
                max="1000"
                value={policyMonthly}
                onChange={(e) => setPolicyMonthly(e.target.value)}
              />
            </label>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                action(() =>
                  req('/policy', {
                    method: 'PATCH',
                    body: {
                      daily_cap: Number(policyDaily),
                      monthly_cap: Number(policyMonthly),
                    },
                  }),
                )
              }
            >
              Save budgets
            </button>
          </section>
          <section className="ws-surface">
            <h2>Recent notifications</h2>
            {data?.notifications.length ? (
              data.notifications.map((n) => (
                <div className="ws-evidence" key={n.id}>
                  <button
                    className="ws-link"
                    onClick={() => setSelectedRun({ id: n.run_id })}
                  >
                    {n.message}
                  </button>
                  <small>{stamp(n.created_at)}</small>
                </div>
              ))
            ) : (
              <p className="muted">
                Signals and completed monitor notifications will appear here.
              </p>
            )}
          </section>
        </aside>
      </div>
      {selectedRun && (
        <section className="ws-surface">
          <div className="ws-section-head">
            <h2>Monitor run {selectedRun.run?.status || 'loading'}</h2>
            <button className="btn sm" onClick={() => setSelectedRun(null)}>
              Close
            </button>
          </div>
          <p>{object(selectedRun.run?.stats_json).error}</p>
          <ol className="ws-timeline">
            {selectedRun.events?.map((e) => (
              <li key={e.id}>
                <time>{stamp(e.created_at)}</time>
                <span>
                  {e.stage}: {e.message}
                </span>
              </li>
            ))}
          </ol>
          <Link to="/foreign-deals">Review saved opportunities</Link>
        </section>
      )}
    </Page>
  );
}
