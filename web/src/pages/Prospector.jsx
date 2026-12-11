import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CircleCheck,
  DollarSign,
  ExternalLink,
  Mail,
  Play,
  Radar,
  Send,
  SlidersHorizontal,
  Sparkles,
  Target,
  UserRound,
  X,
} from 'lucide-react';
import api from '../api.js';
import { cx } from '../lib/cx.js';
import { compact, count, timeAgo, usdWhole } from '../lib/format.js';
import { useInterval } from '../lib/hooks.js';
import { Badge, Chip } from '../ui/Badge.jsx';
import { Button, IconButton } from '../ui/Button.jsx';
import { Dialog } from '../ui/Dialog.jsx';
import { Field, Input, Switch } from '../ui/Field.jsx';
import { Meter, ScoreChip, StatTile } from '../ui/Figures.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Sheet, SheetClose } from '../ui/Sheet.jsx';
import { Callout, Card, CardHeader, CopyButton, EmptyState, InfoTip, Overline, Page, PageHeader, Skeleton } from '../ui/Surface.jsx';
import { SegmentedControl } from '../ui/Tabs.jsx';
import { Table, TableEmpty, Td, Th, Tr } from '../ui/Table.jsx';
import { Tooltip } from '../ui/Tooltip.jsx';
import { useToast } from '../ui/Toast.jsx';
import { BarList, FunnelBars, SegmentedBar } from '../ui/charts/Bars.jsx';
import { Columns } from '../ui/charts/Columns.jsx';

const FINDING_LABEL = {
  ssl: 'Invalid SSL',
  mobile: 'Not mobile-friendly',
  https: 'No HTTPS',
  noindex: 'Hidden from Google',
  conversion: 'No way to enquire',
  stale: 'Not updated in years',
  tracking: 'No analytics',
  tech: 'Outdated tech',
  thin: 'Thin content',
  speed: 'Slow to load',
  seo: 'Weak search listing',
  placeholder: 'Placeholder page',
  social: 'Social page only',
};

const STATUS = {
  new: { label: 'Not checked', tone: 'neutral' },
  auditing: { label: 'Checking', tone: 'info' },
  qualified: { label: 'Ready', tone: 'good' },
  promoted: { label: 'Account', tone: 'accent' },
  rejected: { label: 'Passed', tone: 'neutral' },
  dead: { label: 'Dead site', tone: 'bad' },
  excluded: { label: 'Excluded', tone: 'neutral' },
  known: { label: 'Already ours', tone: 'info' },
  skipped: { label: 'Skipped', tone: 'neutral' },
};

const OUTCOME_ORDER = ['promoted', 'qualified', 'rejected', 'dead', 'excluded', 'known', 'skipped'];

const DRAFT = {
  draft: { label: 'Draft', tone: 'warn' },
  approved: { label: 'Approved', tone: 'info' },
  sending: { label: 'Sending', tone: 'info' },
  sent: { label: 'Sent', tone: 'good' },
};

const TABS = [
  { value: 'qualified', label: 'Ready' },
  { value: 'promoted', label: 'Accounts' },
  { value: 'passed', label: 'Passed' },
];

const scoreTone = (n) => (n >= 75 ? 'hot' : n >= 62 ? 'warm' : 'cold');

function StatusBadge({ status }) {
  const s = STATUS[status] || STATUS.new;
  return <Badge tone={s.tone} dot>{s.label}</Badge>;
}

function dayTick(d, i, n) {
  const date = new Date(d);
  const label = date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const tick = i === n - 1 ? 'Today' : i % 3 === 0 ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : undefined;
  return { label, tick };
}

export default function Prospector() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('qualified');
  const [rows, setRows] = useState(null);
  const [openHost, setOpenHost] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const inFlight = useRef(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    try {
      const [overview, list] = await Promise.all([
        api.prospectorOverview(ctrl.signal),
        api.prospectorList({ status: tab, limit: 100 }, ctrl.signal).catch(() => ({ prospects: [] })),
      ]);
      setData(overview);
      setRows(list.prospects || []);
    } catch (e) {
      if (e.name !== 'AbortError') toast.error(e);
    } finally {
      if (inFlight.current === ctrl) setLoading(false);
    }
  }, [tab, toast]);

  useEffect(() => {
    setRows(null);
    load();
    return () => inFlight.current?.abort();
  }, [load]);

  const live = Boolean(data?.state?.enabled || data?.running || data?.building);
  useInterval(load, 15000, live);

  const toggle = async (enabled) => {
    setBusy('toggle');
    try {
      const state = await api.prospectorUpdate({ enabled });
      setData((d) => ({ ...d, state }));
      toast.success(enabled ? 'Prospector is on' : 'Prospector is off');
      load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const runNow = async () => {
    setBusy('run');
    try {
      await api.prospectorRun();
      toast.info('Queued a round of checks');
      setTimeout(load, 4000);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const state = data?.state;

  return (
    <Page>
      <PageHeader
        title="Prospector"
        description="Works through the imported contact pool on its own. It picks the segment most likely to pay off, checks each company's live website, and turns the best into accounts with a pitch written from what it found. Every email still waits for approval."
        actions={
          data?.ready ? (
            <>
              <label className="flex items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1 text-sm text-muted">
                <Switch checked={Boolean(state?.enabled)} onChange={toggle} disabled={busy === 'toggle'} label="Prospector on" />
                <span className={cx('font-medium', state?.enabled ? 'text-fg' : 'text-muted')}>{state?.enabled ? 'On' : 'Off'}</span>
              </label>
              <Button size="sm" icon={Play} onClick={runNow} loading={busy === 'run'}>
                Run now
              </Button>
              <IconButton icon={SlidersHorizontal} label="Settings" variant="secondary" size="sm" onClick={() => setSettingsOpen(true)} />
            </>
          ) : null
        }
      >
        {state ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            {data?.running ? <Badge tone="info" dot>Checking now</Badge> : null}
            {state.lastTickAt ? <span>Last round {timeAgo(state.lastTickAt)}</span> : <span>Not run yet</span>}
            {state.lastError ? (
              <Tooltip content={state.lastError}>
                <Badge tone="bad" dot tabIndex={0}>Last round failed</Badge>
              </Tooltip>
            ) : null}
          </div>
        ) : null}
      </PageHeader>

      {loading && !data ? (
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
      ) : !data?.ready ? (
        <EmptyState icon={Radar} title="No contact pool on this server" className="mt-10">
          Import a contact database with the lead migration, then come back.
        </EmptyState>
      ) : (
        <Body data={data} rows={rows} tab={tab} setTab={setTab} onOpen={setOpenHost} />
      )}

      {data?.ready ? (
        <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} data={data} onSaved={(s) => { setData((d) => ({ ...d, state: s })); load(); }} />
      ) : null}
      <ProspectSheet host={openHost} onClose={() => setOpenHost(null)} onChanged={load} />
    </Page>
  );
}

function Body({ data, rows, tab, setTab, onOpen }) {
  const { pool, today, funnel, statusCounts, value, handoff } = data;

  const funnelSteps = [
    { key: 'focus', label: 'In focus', count: funnel.inFocus, hint: 'Companies in the industries and revenue bands you target' },
    { key: 'audited', label: 'Checked', count: funnel.audited },
    { key: 'qualified', label: 'Worth pitching', count: funnel.qualified },
    { key: 'promoted', label: 'Accounts', count: funnel.promoted },
    { key: 'contacted', label: 'Emailed', count: funnel.contacted },
    { key: 'won', label: 'Replied', count: funnel.won, tone: 'good' },
  ];

  const daily = data.daily.map((d, i) => {
    const t = dayTick(d.day, i, data.daily.length);
    return { key: String(d.day), label: t.label, tick: t.tick, value: d.audited, tip: d.promoted + ' became accounts' };
  });

  const findingRows = data.findings.slice(0, 8).map((f) => ({
    key: f.key,
    label: FINDING_LABEL[f.key] || f.key,
    value: f.count,
    note: funnel.audited ? Math.round((f.count / funnel.audited) * 100) + '%' : undefined,
  }));

  const outcomeParts = OUTCOME_ORDER.filter((k) => statusCounts[k]).map((k) => ({ key: k, label: STATUS[k].label, value: statusCounts[k] }));

  return (
    <div className="mt-5 flex flex-col gap-4">
      {data.building ? (
        <Callout tone="info" title="Indexing companies">
          The pool is being grouped into companies. Checks start as soon as it finishes.
        </Callout>
      ) : null}
      {!handoff.mailer && data.state.handoff === 'leados' ? (
        <Callout tone="warn" title="Email is not set up">
          Drafts are written, but nothing can be sent until outgoing mail is configured in Settings.
        </Callout>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile icon={Building2} label="Companies" value={compact(pool.companies)} note={compact(pool.contacts) + ' contacts'} tip="Companies with a website in the imported pool" />
        <StatTile icon={Radar} label="Checked today" value={`${count(today.audited)} / ${count(today.auditCap)}`}>
          <Meter value={today.audited} max={Math.max(1, today.auditCap)} label="Checks used today" />
        </StatTile>
        <StatTile icon={Target} label="New accounts today" value={`${count(today.promoted)} / ${count(today.promoteCap)}`}>
          <Meter value={today.promoted} max={Math.max(1, today.promoteCap)} tone="good" label="Accounts made today" />
        </StatTile>
        <StatTile icon={Sparkles} label="Ready to pitch" value={count(statusCounts.qualified || 0)} note={usdWhole(value.ready) + ' estimated'} tip="Qualified companies waiting for a daily slot" />
        <StatTile icon={DollarSign} label="In accounts" value={usdWhole(value.promoted)} note={`${count(funnel.contacted)} emailed · ${count(funnel.won)} replied`} tip="Estimated deal value of the accounts Prospector made" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Funnel" />
          <div className="p-4 pt-1">
            <FunnelBars steps={funnelSteps} unit="companies" labelWidth="w-32" />
          </div>
        </Card>
        <Card>
          <CardHeader title="Checks per day" />
          <div className="p-4 pt-1">
            <Columns data={daily} unit="checks" label="Websites checked per day" />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="What's broken most" />
          <div className="p-4 pt-1">
            {findingRows.length ? (
              <BarList rows={findingRows} labelWidth="w-40" />
            ) : (
              <EmptyState compact title="Nothing checked yet" />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Where checks end up" />
          <div className="p-4 pt-1">
            {outcomeParts.length ? <SegmentedBar parts={outcomeParts} unit="companies" /> : <EmptyState compact title="Nothing checked yet" />}
          </div>
        </Card>
      </div>

      <Segments segments={data.segments} />

      <Card>
        <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <h2 className="text-md font-semibold tracking-tight text-fg">Prospects</h2>
          <SegmentedControl value={tab} onChange={setTab} options={TABS} size="sm" label="Which prospects" />
        </div>
        <div className="p-4 pt-3">
          <ProspectTable rows={rows} tab={tab} onOpen={onOpen} />
        </div>
      </Card>
    </div>
  );
}

function Segments({ segments }) {
  if (!segments?.length) return null;
  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-1.5">
            Where it digs
            <InfoTip content="Each segment is an industry and revenue band. The agent favours segments where checks keep finding fixable websites and where emails get replies, and keeps trying the others now and then." />
          </span>
        }
      />
      <div className="px-4 pb-4">
        <Table label="Segments" maxHeight="420px">
          <thead>
            <tr>
              <Th>Industry</Th>
              <Th>Revenue</Th>
              <Th align="right">Left</Th>
              <Th align="right">Checked</Th>
              <Th tip="Share of checked companies worth pitching">Hit rate</Th>
              <Th align="right">Accounts</Th>
              <Th align="right">Replies</Th>
            </tr>
          </thead>
          <tbody>
            {segments.map((s) => (
              <Tr key={s.segment} className={cx(!s.inFocus && 'opacity-55')}>
                <Td>
                  <span className="text-fg">{s.label}</span>
                  {!s.inFocus ? <Badge className="ml-2" variant="outline">off focus</Badge> : null}
                </Td>
                <Td className="text-muted">{s.revenue}</Td>
                <Td align="right" numeric>{count(s.remaining)}</Td>
                <Td align="right" numeric>{count(s.audited)}</Td>
                <Td>
                  {s.qualifyRate == null ? (
                    <span className="text-faint">-</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Meter value={Math.round(s.qualifyRate * 100)} className="w-20" label="Hit rate" />
                      <span className="tabular text-xs text-muted">{Math.round(s.qualifyRate * 100)}%</span>
                    </span>
                  )}
                </Td>
                <Td align="right" numeric>{count(s.promoted)}</Td>
                <Td align="right" numeric>{s.won ? <span className="text-good-fg">{s.won}</span> : count(s.won)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  );
}

function ProspectTable({ rows, tab, onOpen }) {
  if (!rows) return <Skeleton className="h-48" />;
  return (
    <Table label="Prospects" maxHeight="640px">
      <thead>
        <tr>
          <Th>Company</Th>
          <Th>Segment</Th>
          <Th>Location</Th>
          <Th align="right">Score</Th>
          <Th>{tab === 'passed' ? 'Why' : 'Top issue'}</Th>
          <Th>Contact</Th>
          <Th align="right">Value</Th>
          <Th align="right"><span className="sr-only">Open</span></Th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <TableEmpty colSpan={8}>{tab === 'qualified' ? 'Nothing waiting. Turn Prospector on or run a round.' : 'Nothing here yet.'}</TableEmpty>
        ) : (
          rows.map((p) => (
            <Tr key={p.host} onClick={() => onOpen(p.host)}>
              <Td className="max-w-[240px]">
                <div className="truncate font-medium text-fg">{p.company}</div>
                <div className="truncate text-xs text-faint">{p.host}</div>
              </Td>
              <Td className="max-w-[200px]">
                <div className="truncate text-muted">{p.industry}</div>
                <div className="text-xs text-faint">{p.revenue}</div>
              </Td>
              <Td className="whitespace-nowrap text-muted">{p.location || '-'}</Td>
              <Td align="right">
                <ScoreChip value={p.score} tone={scoreTone(p.score)} />
              </Td>
              <Td className="max-w-[320px]">
                <div className="truncate text-muted">{tab === 'passed' ? p.reason || STATUS[p.status]?.label : p.findings[0]?.line || '-'}</div>
              </Td>
              <Td className="max-w-[200px]">
                {p.contact ? (
                  <>
                    <div className="truncate text-fg">{p.contact.name || p.contact.email}</div>
                    <div className="truncate text-xs text-faint">{p.contact.title || ''}</div>
                  </>
                ) : (
                  <span className="text-faint">-</span>
                )}
              </Td>
              <Td align="right" numeric className="text-muted">{p.value ? usdWhole(p.value) : '-'}</Td>
              <Td align="right">
                <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); onOpen(p.host); }}>
                  Open
                </Button>
              </Td>
            </Tr>
          ))
        )}
      </tbody>
    </Table>
  );
}

function ProspectSheet({ host, onClose, onChanged }) {
  const toast = useToast();
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState(null);

  const fetchOne = useCallback(async () => {
    if (!host) return;
    try {
      setP(await api.prospectorGet(host));
    } catch (e) {
      toast.error(e);
    }
  }, [host, toast]);

  useEffect(() => {
    setP(null);
    fetchOne();
  }, [fetchOne]);

  const act = async (kind, fn, done) => {
    setBusy(kind);
    try {
      await fn();
      if (done) toast.success(done);
      await fetchOne();
      onChanged?.();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const draft = p?.outreach;
  const pitch = draft ? { subject: draft.subject, body: draft.body } : p?.pitch;
  const canPromote = p && !p.accountId && p.contact && p.findings.length > 0 && !['dead', 'excluded', 'known'].includes(p.status);

  return (
    <Sheet open={Boolean(host)} onOpenChange={(o) => !o && onClose()} label={p?.company || 'Prospect'} width="w-[min(720px,100vw)]">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1">
          {p ? (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-lg font-semibold tracking-tight text-fg">{p.company}</h2>
                <StatusBadge status={p.status} />
                {p.account?.sellbird ? <Badge tone="info">Sellbird</Badge> : null}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 text-sm text-muted">
                <span>{p.industry}</span>
                <span>· {p.revenue}</span>
                {p.employees ? <span>· {p.employees} staff</span> : null}
                {p.location ? <span>· {p.location}</span> : null}
              </div>
            </>
          ) : (
            <Skeleton className="h-10 w-64" />
          )}
        </div>
        {p ? <Button size="sm" variant="secondary" icon={ExternalLink} href={'https://' + p.host} target="_blank" rel="noreferrer">Website</Button> : null}
        <SheetClose asChild>
          <IconButton icon={X} label="Close" tooltip={false} />
        </SheetClose>
      </header>

      {!p ? (
        <div className="flex flex-col gap-3 p-5">
          <Skeleton className="h-16" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-5 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <ScoreChip label="Score" value={p.score} tone={scoreTone(p.score)} />
              <ScoreChip label="Fit" value={p.fit} />
              <ScoreChip label="Pain" value={p.pain} />
              <ScoreChip label="Reach" value={p.reach} />
              {p.value ? <ScoreChip label="Deal" value={usdWhole(p.value)} /> : null}
              {p.reason ? <span className="text-sm text-muted">{p.reason}</span> : null}
            </div>

            <section>
              <Overline className="mb-2">What the check found</Overline>
              {p.findings.length ? (
                <ul className="flex flex-col gap-1.5">
                  {p.findings.map((f) => (
                    <li key={f.key} className="flex items-start gap-2 text-sm text-fg">
                      <Badge tone="warn" className="mt-0.5">{FINDING_LABEL[f.key] || f.key}</Badge>
                      <span>{f.line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nothing worth pitching.</p>
              )}
            </section>

            <section>
              <Overline className="mb-2">Who to email</Overline>
              <div className="flex flex-col gap-2">
                {[p.contact, ...(p.backups || [])].filter(Boolean).map((c, i) => (
                  <div key={c.email} className="flex items-center gap-3 rounded-md border border-line bg-panel px-3 py-2">
                    <Icon icon={UserRound} className="text-faint" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-fg">
                        {c.name || c.email}
                        {i === 0 ? <Badge tone="accent" className="ml-2">first choice</Badge> : null}
                      </div>
                      <div className="truncate text-xs text-muted">{[c.title, c.email, c.phone].filter(Boolean).join(' · ')}</div>
                    </div>
                    {!c.onHost ? (
                      <Tooltip content="This address is not on the company's own domain">
                        <Badge tone="warn" tabIndex={0}>other domain</Badge>
                      </Tooltip>
                    ) : null}
                  </div>
                ))}
                {!p.contact ? <p className="text-sm text-muted">No one suitable on file.</p> : null}
              </div>
            </section>

            {pitch ? (
              <section>
                <div className="mb-2 flex items-center gap-2">
                  <Overline className="flex-1">{draft ? 'Email' : 'Pitch'}</Overline>
                  {draft ? <Badge tone={DRAFT[draft.approval_state]?.tone || 'neutral'} dot>{DRAFT[draft.approval_state]?.label || draft.approval_state}</Badge> : null}
                  {p.pitch?.fallback ? (
                    <Tooltip content={p.pitch.reason || 'Written from the template'}>
                      <Badge variant="outline" tabIndex={0}>template</Badge>
                    </Tooltip>
                  ) : null}
                  <CopyButton text={pitch.subject + '\n\n' + pitch.body} />
                </div>
                <div className="rounded-md border border-line bg-panel">
                  <div className="border-b border-line px-3 py-2 text-sm font-medium text-fg">{pitch.subject}</div>
                  <pre className="whitespace-pre-wrap px-3 py-2 font-sans text-sm leading-relaxed text-fg">{pitch.body}</pre>
                </div>
                {draft?.error ? <Callout tone="bad" className="mt-2">{draft.error}</Callout> : null}
              </section>
            ) : null}
          </div>
        </div>
      )}

      {p ? (
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
          {!p.accountId && p.status !== 'skipped' ? (
            <Button variant="ghost" onClick={() => act('skip', () => api.prospectorSkip(p.host), 'Skipped')} loading={busy === 'skip'}>
              Skip
            </Button>
          ) : null}
          {canPromote ? (
            <Button variant="primary" icon={CircleCheck} onClick={() => act('promote', () => api.prospectorPromote(p.host), 'Account made')} loading={busy === 'promote'}>
              Make account
            </Button>
          ) : null}
          {draft?.approval_state === 'draft' ? (
            <Button variant="primary" icon={Mail} onClick={() => act('approve', () => api.approveOutreach(draft.id), 'Approved')} loading={busy === 'approve'}>
              Approve email
            </Button>
          ) : null}
          {draft?.approval_state === 'approved' ? (
            <Button variant="primary" icon={Send} onClick={() => act('send', () => api.sendOutreach(draft.id), 'Sent')} loading={busy === 'send'}>
              Send now
            </Button>
          ) : null}
        </footer>
      ) : null}
    </Sheet>
  );
}

function SettingsDialog({ open, onOpenChange, data, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && data?.state) {
      const s = data.state;
      setForm({
        dailyAuditCap: String(s.dailyAuditCap),
        dailyPromoteCap: String(s.dailyPromoteCap),
        minScore: String(s.minScore),
        handoff: s.handoff,
        buckets: s.focus.buckets || [],
        excludeIndustries: s.focus.excludeIndustries || [],
      });
    }
  }, [open, data]);

  const flip = (key, v) => setForm((f) => ({ ...f, [key]: f[key].includes(v) ? f[key].filter((x) => x !== v) : [...f[key], v] }));

  const save = async () => {
    setSaving(true);
    try {
      const state = await api.prospectorUpdate({
        dailyAuditCap: Number(form.dailyAuditCap),
        dailyPromoteCap: Number(form.dailyPromoteCap),
        minScore: Number(form.minScore),
        handoff: form.handoff,
        focus: { buckets: form.buckets, industries: [], excludeIndustries: form.excludeIndustries },
      });
      toast.success('Saved');
      onSaved(state);
      onOpenChange(false);
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  const handoffOptions = useMemo(
    () => [
      { value: 'leados', label: 'Approve here' },
      { value: 'sellbird', label: 'Sellbird', disabled: !data?.handoff?.sellbird },
    ],
    [data]
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Prospector settings"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={!form}>Save</Button>
        </>
      }
    >
      {form ? (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Websites checked per day">
              <Input numeric inputMode="numeric" value={form.dailyAuditCap} onChange={(e) => setForm({ ...form, dailyAuditCap: e.target.value })} />
            </Field>
            <Field label="New accounts per day">
              <Input numeric inputMode="numeric" value={form.dailyPromoteCap} onChange={(e) => setForm({ ...form, dailyPromoteCap: e.target.value })} />
            </Field>
            <Field label="Minimum score">
              <Input numeric inputMode="numeric" value={form.minScore} onChange={(e) => setForm({ ...form, minScore: e.target.value })} />
            </Field>
          </div>

          <Field label="Who sends the email">
            <SegmentedControl value={form.handoff} onChange={(v) => setForm({ ...form, handoff: v })} options={handoffOptions} size="sm" label="Who sends the email" />
          </Field>

          <div>
            <div className="mb-2 text-xs font-medium text-muted">Revenue bands to target</div>
            <div className="flex flex-wrap gap-1.5">
              {data.buckets.map((b) => (
                <Chip key={b.key} selected={form.buckets.includes(b.key)} onClick={() => flip('buckets', b.key)}>{b.label}</Chip>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-muted">Industries to skip</div>
            <div className="flex flex-wrap gap-1.5">
              {data.industries.filter((i) => i !== 'Unknown').map((i) => (
                <Chip key={i} selected={form.excludeIndustries.includes(i)} onClick={() => flip('excludeIndustries', i)}>{i}</Chip>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
