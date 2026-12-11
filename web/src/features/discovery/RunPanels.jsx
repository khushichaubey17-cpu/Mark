import React from 'react';
import { ArrowRight, Radar } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { dateTime, humanize, tokensK, usd } from '../../lib/format.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Stat, Ticker } from '../../ui/Figures.jsx';
import { Spinner } from '../../ui/Icon.jsx';
import { Callout, Card, CardHeader, EmptyState, Progress } from '../../ui/Surface.jsx';
import { Table, Td, Th, Tr } from '../../ui/Table.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';
import { SegmentedBar } from '../../ui/charts/Bars.jsx';

const STATUS_TONE = { done: 'good', failed: 'bad', cancelled: 'neutral', running: 'accent', queued: 'accent' };
const FINISHED = ['done', 'failed', 'cancelled'];

/** A sweep in flight: what it is on now, how far along, and the counts as they climb. */
export function LiveRun({ run, onCancel }) {
  const done = run.progress?.done || 0;
  const total = run.progress?.total || 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <Card aria-live="polite">
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
        <Spinner className="text-accent-fg" label="Sweep running" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-tight text-fg">Sweeping {run.area_label}</h2>
          <p className="truncate text-sm text-muted">
            {run.progress?.currentCategory ? 'Now on ' + humanize(run.progress.currentCategory) : 'Queued - waiting for the worker'}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-4 px-4 pt-4 sm:grid-cols-4">
        <Stat label="Categories" value={<><Ticker value={done} /><span className="text-base font-medium text-faint"> / {total}</span></>} />
        <Stat label="Seen" value={<Ticker value={run.found_count || 0} />} note="businesses returned" />
        <Stat label="New" value={<Ticker value={run.new_count || 0} />} note="not on file before" />
        <Stat label="Duplicates" value={<Ticker value={run.dupe_count || 0} />} note="already in the system" />
      </div>
      <div className="p-4">
        <Progress value={pct} label="Sweep progress" />
      </div>
    </Card>
  );
}

/** What a finished sweep brought in, and what it cost. */
export function FinishedRun({ run }) {
  const p = run.params || {};
  return (
    <Card>
      <CardHeader
        title={(run.status === 'done' ? 'Sweep of ' : run.status === 'failed' ? 'Failed sweep of ' : 'Cancelled sweep of ') + run.area_label}
        description={humanize(run.source) + ' · ' + (run.categories || []).length + ' categories · ' + dateTime(run.created_at)}
        actions={
          <>
            <Badge tone={STATUS_TONE[run.status] || 'neutral'} dot>
              {run.status}
            </Badge>
            <Button size="sm" variant="primary" to="/review" iconRight={ArrowRight}>
              Open review queue
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
        <Stat label="New" value={Number(run.new_count || 0).toLocaleString()} note="leads added" />
        <Stat label="Seen" value={Number(run.found_count || 0).toLocaleString()} note="businesses returned" />
        <Stat label="Duplicates" value={Number(run.dupe_count || 0).toLocaleString()} note="skipped, already on file" />
        <Stat
          label="Cost"
          value={Number(run.cost_usd) > 0 ? usd(run.cost_usd) : run.source === 'combined' ? 'Unpriced' : 'Free'}
          note={
            Number(run.cost_usd) > 0
              ? p.costEstimateIncomplete
                ? 'known estimate'
                : 'spent'
              : run.tokens_in || run.tokens_out
                ? tokensK(run.tokens_in, run.tokens_out) + ' tokens'
                : 'no paid calls'
          }
        />
      </div>
      {p.excluded > 0 || p.enrichQueued > 0 || ((run.tokens_in || run.tokens_out) && Number(run.cost_usd) > 0) ? (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pb-4">
          {p.excluded > 0 ? (
            <Tooltip content="Chains, government bodies and placeholder listings - in the Rejected queue with the reason">
              <Badge tone="bad" tabIndex={0}>
                {p.excluded} not prospects
              </Badge>
            </Tooltip>
          ) : null}
          {p.enrichQueued > 0 ? <Badge tone="info">{p.enrichQueued} Maps lookups queued</Badge> : null}
          {(run.tokens_in || run.tokens_out) && Number(run.cost_usd) > 0 ? <Badge tone="neutral">{tokensK(run.tokens_in, run.tokens_out)} tokens</Badge> : null}
        </div>
      ) : null}
      {run.error ? (
        <div className="px-4 pb-4">
          <Callout tone="bad">{run.error}</Callout>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * When two providers sweep the same categories: how much each found alone and
 * how much they agree on, then the per-category detail. Candidate counts are
 * discovery yield, not verified buyers.
 */
export function Comparison({ run }) {
  const p = run.params || {};
  const reports = p.discoveryReports || [];
  if (!reports.length) return null;
  const sum = (k) => reports.reduce((n, r) => n + (r[k] || 0), 0);
  const both = sum('overlap');
  const luna = sum('lunaOnly');
  const gemini = sum('geminiOnly');
  return (
    <Card>
      <CardHeader
        title="Discovery comparison"
        description="Candidate counts show discovery yield, not verified buyers. Shared candidates are counted once after merging. Existing leads and exclusions are checked separately."
      />
      <div className="p-4">
        <SegmentedBar
          parts={[
            { key: 'both', label: 'Found by both', value: both, hint: 'The same business from both providers' },
            { key: 'luna', label: 'Only Luna', value: luna },
            { key: 'gemini', label: 'Only Gemini', value: gemini },
          ]}
        />
        <p className="mt-3 text-sm text-muted">
          <span className="tabular font-medium text-fg">{p.attemptedRequests ?? 0}</span> provider requests used
          {p.requestLimit ? ' of ' + p.requestLimit : ' (no request cutoff)'}. Counts are per category; existing records are deduplicated at
          ingestion.
        </p>
        <Table className="mt-3" label="Per category and provider">
          <thead>
            <tr>
              <Th>Category</Th>
              <Th>Provider</Th>
              <Th align="right">Candidates</Th>
              <Th align="right">With phone</Th>
              <Th align="right">Requests</Th>
              <Th align="right">Known estimate</Th>
            </tr>
          </thead>
          <tbody>
            {reports.flatMap((r) =>
              Object.entries(r.providers || {}).map(([provider, v]) => (
                <Tr key={r.categoryId + provider}>
                  <Td>{humanize(r.categoryId)}</Td>
                  <Td className="text-muted">{provider}</Td>
                  <Td numeric>{v.candidates}</Td>
                  <Td numeric>{v.withPhone}</Td>
                  <Td numeric>{v.calls}</Td>
                  <Td numeric>{usd(v.estimatedCostUsd, 4)}</Td>
                </Tr>
              ))
            )}
          </tbody>
        </Table>
        {reports[0].costNote ? <p className="mt-3 text-xs leading-snug text-muted">{reports[0].costNote}</p> : null}
        {[...new Set(p.warnings || [])].map((w) => (
          <Callout key={w} tone="warn" className="mt-2">
            {w}
          </Callout>
        ))}
        {run.status === 'failed' && run.error ? (
          <Callout tone="bad" className="mt-2">
            {run.error}
          </Callout>
        ) : null}
      </div>
    </Card>
  );
}

/** Every sweep, newest first. Click one to see what it did. */
export function SweepHistory({ runs, selectedId, onSelect }) {
  if (!runs) return null;
  if (runs.length === 0) {
    return (
      <Card>
        <EmptyState compact icon={Radar} title="No sweeps yet">
          Pick an area and what you sell into above. Every sweep is listed here with what it found and what it cost.
        </EmptyState>
      </Card>
    );
  }
  const t = runs.reduce(
    (a, r) => ({
      calls: a.calls + (r.api_calls || 0),
      tin: a.tin + (r.tokens_in || 0),
      tout: a.tout + (r.tokens_out || 0),
      usd: a.usd + Number(r.cost_usd || 0),
      found: a.found + (r.found_count || 0),
      nw: a.nw + (r.new_count || 0),
    }),
    { calls: 0, tin: 0, tout: 0, usd: 0, found: 0, nw: 0 }
  );
  return (
    <Card>
      <CardHeader title="Sweeps" description="Click a sweep to see what it found." />
      <div className="p-4">
        <Table maxHeight="max-h-[420px]" label="Sweep history">
          <thead>
            <tr>
              <Th>Area</Th>
              <Th>Source</Th>
              <Th align="right">Cats</Th>
              <Th>Status</Th>
              <Th align="right">Found</Th>
              <Th align="right">New</Th>
              <Th align="right">Dupes</Th>
              <Th align="right" tip="Leads from this sweep still in the database today, after merges and cleanups">
                Stored
              </Th>
              <Th align="right">Calls</Th>
              <Th align="right" tip="Prompt and completion tokens. Only a model-backed sweep spends any.">
                Tokens
              </Th>
              <Th align="right">Cost</Th>
              <Th>When</Th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <Tr key={r.id} selected={r.id === selectedId} onClick={() => onSelect(r)}>
                <Td>
                  <button type="button" className="text-left font-medium text-fg" onClick={() => onSelect(r)}>
                    {r.area_label}
                  </button>
                  <div className="tabular text-xs text-faint">{(r.radius_m / 1000).toFixed(1)} km</div>
                </Td>
                <Td>
                  <Badge tone={String(r.source).startsWith('gemini') ? 'warn' : 'info'}>{String(r.source).replace('_', ' ')}</Badge>
                  {r.llm_model ? <div className="mt-0.5 text-xs text-faint">{r.llm_model}</div> : null}
                </Td>
                <Td numeric>{(r.categories || []).length}</Td>
                <Td>
                  <Badge tone={STATUS_TONE[r.status] || 'warn'} dot>
                    {r.status}
                  </Badge>
                </Td>
                <Td numeric className="text-muted">{r.found_count}</Td>
                <Td numeric>{r.new_count}</Td>
                <Td numeric className="text-muted">{r.dupe_count}</Td>
                <Td numeric>{r.lead_count ?? '-'}</Td>
                <Td numeric>{r.api_calls}</Td>
                <Td numeric>
                  {/* Only a model-backed sweep spends tokens; OSM and Places spend none. */}
                  {r.tokens_in || r.tokens_out ? (
                    <Tooltip content={'prompt ' + (r.tokens_in || 0) + ' / completion ' + (r.tokens_out || 0)}>
                      <span tabIndex={0}>{tokensK(r.tokens_in, r.tokens_out)}</span>
                    </Tooltip>
                  ) : (
                    <span className="text-faint">-</span>
                  )}
                </Td>
                <Td numeric>
                  {Number(r.cost_usd) > 0 ? (
                    usd(r.cost_usd) + (r.params?.costEstimateIncomplete ? ' est.' : '')
                  ) : (
                    <span className="text-faint">{r.source === 'combined' ? 'Unpriced' : 'free'}</span>
                  )}
                </Td>
                <Td className={cx('whitespace-nowrap text-xs text-muted')}>{dateTime(r.created_at)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        <p className="tabular mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          <span>
            <strong className="font-semibold text-fg">{runs.length}</strong> sweeps{runs.length >= 500 ? ' (the latest 500)' : ''}
          </span>
          <span>
            <strong className="font-semibold text-fg">{t.found.toLocaleString()}</strong> found ·{' '}
            <strong className="font-semibold text-fg">{t.nw.toLocaleString()}</strong> new
          </span>
          <span>
            <strong className="font-semibold text-fg">{t.calls.toLocaleString()}</strong> API calls
          </span>
          <span>
            tokens <strong className="font-semibold text-fg">{t.tin.toLocaleString()}</strong> in /{' '}
            <strong className="font-semibold text-fg">{t.tout.toLocaleString()}</strong> out
          </span>
          <span>
            spend <strong className="font-semibold text-fg">{usd(t.usd)}</strong>
          </span>
        </p>
      </div>
    </Card>
  );
}

export const isFinished = (run) => Boolean(run) && FINISHED.includes(run.status);
