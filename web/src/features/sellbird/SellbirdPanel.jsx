import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MailCheck,
  MessageSquare,
  Radar,
  RefreshCw,
  Send,
  ShieldCheck,
  Undo2,
  Users,
} from 'lucide-react';
import api from '../../api.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { CountUp, ScoreChip, StatTile } from '../../ui/Figures.jsx';
import { Field, Input } from '../../ui/Field.jsx';
import { Select } from '../../ui/Select.jsx';
import { Card, CardHeader, Callout, EmptyState, InfoTip, Skeleton } from '../../ui/Surface.jsx';
import { Table, TableEmpty, Td, Th, Tr } from '../../ui/Table.jsx';
import { SegmentedControl } from '../../ui/Tabs.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';
import { BarList, FunnelBars } from '../../ui/charts/Bars.jsx';
import { useToast } from '../../ui/Toast.jsx';

const EMAIL_TONE = { verified: 'good', risky: 'warn', guess: 'neutral', invalid: 'bad' };
const WARMTH_TONE = { Opportunity: 'good', Engaged: 'accent', Warm: 'warn', Suppressed: 'bad' };
const INTENT_TONE = { interested: 'good', accepted_offer: 'good', question: 'accent', objection: 'warn', not_interested: 'bad', unsubscribe: 'bad', ooo: 'neutral' };
const humanize = (s) => String(s || '').replace(/_/g, ' ');
const scoreTone = (n) => (n >= 60 ? 'hot' : n >= 35 ? 'warm' : 'cold');
const partsTip = (p) => (p ? `Reach ${p.reach}/35 · Need ${p.need}/40 · Intent ${p.intent}/25`
  + (p.why?.length ? '\n' + p.why.join(', ') : '') + (p.against?.length ? '\nAgainst: ' + p.against.join(', ') : '') : 'Not scored yet');

function useOverview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      setData(await api.sellbirdOverview());
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { data, error, reload: load };
}

function MailboxCard() {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null);
  useEffect(() => { api.mailerStatus().then(setStatus).catch(() => setStatus(null)); }, []);

  const test = async (send) => {
    setBusy(send ? 'send' : 'check');
    try {
      const r = await api.mailerTest({ send });
      toast.success(send ? 'Test email sent to ' + r.to : 'Signed in to ' + r.host);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Mailbox"
        icon={Mail}
        description="The SMTP mailbox LeadOS sends approved outreach from (the same one the Dudestrap API uses). Sellbird sends its own campaigns from it too, with its own daily limit."
        actions={status?.ready ? <Badge tone="good" dot>Ready</Badge> : <Badge tone="warn" dot>Off</Badge>}
      />
      <div className="grid grid-cols-2 gap-3 p-4 text-sm">
        <div className="min-w-0"><div className="text-xs text-faint">From</div><div className="truncate text-fg">{status?.from || '—'}</div></div>
        <div className="min-w-0"><div className="text-xs text-faint">Server</div><div className="truncate text-fg">{status?.host ? `${status.host}:${status.port}` : '—'}</div></div>
        <div className="min-w-0"><div className="text-xs text-faint">Daily cap</div><div className="tabular text-fg">{status?.dailyCap ?? '—'}</div></div>
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-xs text-faint">Postal address<InfoTip content="Cold email must carry a real postal address (CAN-SPAM). Set OUTREACH_POSTAL_ADDRESS on the server; sending refuses to run without it." /></div>
          <div className="text-fg">{status ? (status.postalAddress ? 'Set' : 'Missing') : '—'}</div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-4">
        <Button size="sm" variant="secondary" icon={ShieldCheck} loading={busy === 'check'} disabled={!status?.ready} onClick={() => test(false)}>Check sign-in</Button>
        <Button size="sm" variant="ghost" icon={Send} loading={busy === 'send'} disabled={!status?.ready} onClick={() => test(true)}>Send test to self</Button>
      </div>
    </Card>
  );
}

function DiscoveryCard({ overview, onFinished }) {
  const toast = useToast();
  const providers = overview?.providers || [];
  const [provider, setProvider] = useState(overview?.defaultProvider || 'osm');
  const [terms, setTerms] = useState('dentist, lawyer');
  const [cities, setCities] = useState('Austin, TX; Leeds; Toronto');
  const [limit, setLimit] = useState('50');
  const [estimate, setEstimate] = useState(null);
  const [busy, setBusy] = useState(null);
  const [run, setRun] = useState(overview?.discovery || null);
  const wasRunning = useRef(Boolean(overview?.discovery?.running));

  const body = useMemo(() => ({ provider, terms, cities, limit: Number(limit) || 50, maxSpend: 1 }), [provider, terms, cities, limit]);
  useEffect(() => { setEstimate(null); }, [body]);

  useEffect(() => {
    if (!run?.running) return undefined;
    const id = setInterval(async () => {
      try {
        const next = await api.sellbirdDiscovery();
        setRun(next);
        if (!next.running && wasRunning.current) {
          wasRunning.current = false;
          onFinished?.(next);
        }
      } catch { /* the next tick tries again */ }
    }, 5000);
    return () => clearInterval(id);
  }, [run?.running, onFinished]);

  const doEstimate = async () => {
    setBusy('estimate');
    try { setEstimate(await api.sellbirdEstimate(body)); } catch (err) { toast.error(err.message); } finally { setBusy(null); }
  };
  const doRun = async () => {
    setBusy('run');
    try {
      await api.sellbirdDiscover(body);
      wasRunning.current = true;
      setRun({ running: true, params: { queries: estimate?.query_count } });
      toast.info('Sellbird is searching. Results sync here when it finishes.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };

  const report = run?.report;
  const options = providers.map((p) => ({
    value: p.key,
    label: p.label,
    hint: p.free ? 'Free' : p.ready ? p.cost : 'Needs a key',
    disabled: !p.ready,
  }));

  return (
    <Card>
      <CardHeader
        title="Find companies abroad"
        icon={Radar}
        description="Sellbird searches each business type in each city, then reads every company's own site for buying signals. OpenStreetMap is free; paid sources show their cost before anything runs."
        actions={run?.running ? <Badge tone="accent" dot>Searching</Badge> : null}
      />
      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <Field label="Source">
          <Select value={provider} onChange={setProvider} options={options.length ? options : [{ value: 'osm', label: 'OpenStreetMap', hint: 'Free' }]} aria-label="Discovery source" />
        </Field>
        <Field label="Per search">
          <Input numeric value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Companies per search" />
        </Field>
        <Field label="Business types">
          <Input value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="dentist, lawyer, plumber" aria-label="Business types, comma separated" />
        </Field>
        <Field label="Cities">
          <Input value={cities} onChange={(e) => setCities(e.target.value)} placeholder="Austin, TX; Leeds; Toronto" aria-label="Cities, separated by semicolons" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
        <Button size="sm" variant="secondary" loading={busy === 'estimate'} disabled={run?.running} onClick={doEstimate}>Estimate</Button>
        <Button size="sm" variant="primary" icon={Radar} loading={busy === 'run'} disabled={!estimate || run?.running} onClick={doRun}>Search</Button>
        {estimate ? (
          <span className="tabular text-sm text-muted">
            {estimate.query_count} searches · {estimate.free ? 'free' : '$' + Number(estimate.estimated_cost).toFixed(2)}
          </span>
        ) : null}
        {estimate && Object.keys(estimate.renamed || {}).length ? (
          <span className="text-xs text-faint">{Object.entries(estimate.renamed).map(([a, b]) => `${a} → ${b}`).join(', ')}</span>
        ) : null}
        {estimate?.unsupported?.length ? (
          <Badge tone="warn" title="This source has no category for these; they are skipped">Skipped: {estimate.unsupported.join(', ')}</Badge>
        ) : null}
      </div>
      {report ? (
        <div className="grid grid-cols-2 gap-3 border-t border-line p-4 text-sm sm:grid-cols-4">
          <div><div className="text-xs text-faint">Found</div><div className="tabular text-fg">{report.found ?? 0}</div></div>
          <div><div className="text-xs text-faint">New</div><div className="tabular text-fg">{report.new_companies ?? 0}</div></div>
          <div><div className="text-xs text-faint">Sites read</div><div className="tabular text-fg">{report.profiled_companies ?? 0}</div></div>
          <div><div className="text-xs text-faint">Cost</div><div className="tabular text-fg">${Number(report.actual_cost || 0).toFixed(2)}</div></div>
          {report.errors?.length ? <div className="col-span-full text-xs text-bad">{report.errors.slice(0, 2).join(' · ')}</div> : null}
        </div>
      ) : null}
    </Card>
  );
}

export default function SellbirdPanel() {
  const toast = useToast();
  const { data, error, reload } = useOverview();
  const [accounts, setAccounts] = useState(null);
  const [busy, setBusy] = useState(null);
  const [view, setView] = useState('active');
  const [rowBusy, setRowBusy] = useState(null);

  const loadAccounts = useCallback(async () => {
    try { setAccounts((await api.sellbirdAccounts(200, view)).accounts); } catch { setAccounts([]); }
  }, [view]);
  useEffect(() => { setAccounts(null); loadAccounts(); }, [loadAccounts]);

  const decide = async (account, action) => {
    setRowBusy(account.id);
    try {
      if (action === 'exclude') await api.sellbirdExclude(account.id, 'Not a fit');
      else await api.sellbirdRestore(account.id);
      toast.success(action === 'exclude' ? `${account.name} excluded` : `${account.name} restored`);
      await Promise.all([reload(), loadAccounts()]);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRowBusy(null);
    }
  };

  const sync = useCallback(async (quiet) => {
    setBusy('sync');
    try {
      const r = await api.sellbirdSync();
      if (!quiet) toast.success(`Synced ${r.companies} companies · ${r.created} new · ${r.warmed} moved up`
        + (r.newlyExcluded ? ` · ${r.newlyExcluded} excluded` : '')
        + (r.noWebsite ? ` · ${r.noWebsite} without a website stay in Sellbird` : ''));
      await Promise.all([reload(), loadAccounts()]);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }, [reload, loadAccounts, toast]);

  const push = async () => {
    setBusy('push');
    try {
      const r = await api.sellbirdPush();
      toast.success(r.pushed ? `${r.pushed} accounts handed to Sellbird` : r.message || 'Nothing to push');
      await Promise.all([reload(), loadAccounts()]);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };

  const t = data?.totals;
  const funnel = t ? [
    { key: 'companies', label: 'Companies', count: t.companies },
    { key: 'people', label: 'People', count: t.people },
    { key: 'verified', label: 'Verified email', count: t.verified, hint: 'Checked deliverable; risky (catch-all) addresses are counted apart' },
    { key: 'sent', label: 'Emails sent', count: t.sent },
    { key: 'replied', label: 'Replied', count: t.replied, tone: 'good' },
  ] : [];
  const emailRows = Object.entries(data?.emails || {})
    .map(([k, v]) => ({ key: k, label: humanize(k), value: Number(v) || 0, tone: k === 'invalid' ? 'bad' : undefined }))
    .sort((a, b) => b.value - a.value);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader
          title="Sellbird"
          icon={MailCheck}
          description="Email outreach for foreign clients. Sellbird finds companies abroad, finds who decides, checks their address and drafts each email. Nothing sends until you approve it in Sellbird; replies sync back here every 15 minutes."
          actions={
            <>
              {data ? (data.connected ? <Badge tone="good" dot>Connected</Badge> : <Badge tone="warn" dot>Offline</Badge>) : null}
              <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy === 'sync'} disabled={!data?.connected} onClick={() => sync(false)}>Sync</Button>
              <Button size="sm" variant="secondary" icon={Send} loading={busy === 'push'} disabled={!data?.connected || !data?.pushable} onClick={push}
                title="Hand foreign accounts with a website to Sellbird">
                Push {data?.pushable ? data.pushable : ''}
              </Button>
              <Button size="sm" variant="primary" icon={ExternalLink} disabled={!data?.dashboardUrl} onClick={() => window.open(data.dashboardUrl, '_blank', 'noopener')}>
                Open Sellbird
              </Button>
            </>
          }
        />
        {error ? <div className="p-4"><Callout tone="bad" title="Could not load Sellbird">{error}</Callout></div> : null}
        {data && !data.connected ? (
          <div className="p-4">
            <Callout tone="warn" title={data.reason === 'not_configured' ? 'Not connected' : 'Sellbird is not running'}>
              {data.reason === 'not_configured' ? 'Set SELLBIRD_TOKEN on the server.' : 'docker compose -f integrations/sellbird/compose.yml up -d'}
            </Callout>
          </div>
        ) : null}
        <div className="h-4" />
      </Card>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile icon={Building2} label="Companies" value={t ? <CountUp value={t.companies} /> : <Skeleton className="h-8 w-12" />} tip="Companies Sellbird holds: found by its searches or pushed from LeadOS" />
        <StatTile icon={Users} label="People" value={t ? <CountUp value={t.people} /> : <Skeleton className="h-8 w-12" />} tip="Named decision makers and published company inboxes" />
        <StatTile icon={CheckCircle2} label="Verified" value={t ? <CountUp value={t.verified} /> : <Skeleton className="h-8 w-12" />} tip="Addresses a verifier confirmed. Guesses are never sent" />
        <StatTile icon={Clock} label="To approve" value={t ? <CountUp value={t.waiting} /> : <Skeleton className="h-8 w-12" />} tip="Drafts waiting in Sellbird's Outbox for you to read and approve" />
        <StatTile icon={Send} label="Sent" value={t ? <CountUp value={t.sent} /> : <Skeleton className="h-8 w-12" />} tip="Emails that left the mailbox" />
        <StatTile icon={MessageSquare} label="Replies" value={t ? <CountUp value={t.replied} /> : <Skeleton className="h-8 w-12" />} tip="People who wrote back (opt-outs are counted apart)" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Pipeline" description="How far companies get: found, a person named, a verified address, emailed, replied. The percentage is of the stage above." />
          <div className="p-4">{t ? <FunnelBars steps={funnel} unit="" /> : <Skeleton className="h-40" />}</div>
        </Card>
        <Card>
          <CardHeader title="Email checks" description="Verified: deliverable. Risky: a catch-all domain, sent only if you allow it in Sellbird. Guess: never sent. Invalid: dropped." />
          <div className="p-4">
            {emailRows.length ? <BarList rows={emailRows} /> : data ? <EmptyState compact title="No addresses yet" /> : <Skeleton className="h-40" />}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        {data?.connected ? <DiscoveryCard overview={data} onFinished={() => sync(true)} /> : <Card><Skeleton className="h-64" /></Card>}
        <MailboxCard />
      </div>

      <Card>
        <CardHeader
          title="Accounts in Sellbird"
          description="Best first. Score = Reach (can we get to the owner, 35) + Need (gaps Tanz fixes, 40) + Intent (ads, hiring, replies, 25). Public bodies, chains and listing pages are excluded automatically and Sellbird never emails them; Restore overrules that for good. LeadOS never emails these accounts itself, so nobody gets two."
          actions={
            <SegmentedControl
              size="sm"
              value={view}
              onChange={setView}
              label="Which accounts"
              options={[
                { value: 'active', label: 'Best first', count: data?.linkedAccounts },
                { value: 'excluded', label: 'Excluded', count: data?.excludedAccounts },
              ]}
            />
          }
        />
        <div className="p-2">
          <Table label="Accounts in Sellbird" maxHeight={560}>
            <thead>
              <tr>
                <Th align="right" tip="0-100: Reach 35 + Need 40 + Intent 25. Hover a score for its parts">Score</Th>
                <Th>Company</Th>
                <Th>{view === 'excluded' ? 'Why excluded' : 'Why'}</Th>
                <Th align="right">People</Th>
                <Th>Email</Th>
                <Th align="right">Sent</Th>
                <Th align="right" tip="Drafts waiting for approval in Sellbird">To approve</Th>
                <Th>Reply</Th>
                <Th>Stage</Th>
                <Th align="right"><span className="sr-only">Actions</span></Th>
              </tr>
            </thead>
            <tbody>
              {accounts === null ? (
                <TableEmpty colSpan={10}><Skeleton className="h-6" /></TableEmpty>
              ) : accounts.length === 0 ? (
                <TableEmpty colSpan={10}>{view === 'excluded' ? 'Nothing excluded.' : 'No accounts yet: search above, or push foreign accounts.'}</TableEmpty>
              ) : accounts.map((a) => (
                <Tr key={a.id}>
                  <Td numeric>
                    <Tooltip content={partsTip(a.scoreParts)}>
                      <ScoreChip value={a.score} tone={scoreTone(a.score)} tabIndex={0} />
                    </Tooltip>
                  </Td>
                  <Td>
                    <div className="flex max-w-72 items-center gap-1.5">
                      <span className="truncate font-medium text-fg">{a.name}</span>
                      {a.foundBy?.length > 1 ? <Badge tone="accent" title="Found by LeadOS and by Sellbird">Both</Badge>
                        : a.foundBy?.[0] === 'leados' ? <Badge tone="neutral" title="Found by LeadOS, handed to Sellbird">LeadOS</Badge> : null}
                    </div>
                    <div className="max-w-64 truncate text-xs text-faint">{[a.location || a.domain, a.country].filter(Boolean).join(' · ')}</div>
                  </Td>
                  <Td>
                    {a.excluded ? (
                      <Badge tone="bad">{a.excluded.reason}</Badge>
                    ) : (
                      <div className="flex max-w-72 flex-wrap gap-1">
                        {(a.scoreParts?.why || []).slice(0, 2).map((w) => <Badge key={w} tone="neutral">{w}</Badge>)}
                        {(a.scoreParts?.against || []).slice(0, 1).map((w) => <Badge key={w} tone="warn">{w}</Badge>)}
                        {!a.scoreParts ? <span className="text-faint">—</span> : null}
                      </div>
                    )}
                  </Td>
                  <Td numeric>{a.sellbird.people ?? 0}</Td>
                  <Td>{a.sellbird.best_email ? <Badge tone={EMAIL_TONE[a.sellbird.best_email] || 'neutral'}>{a.sellbird.best_email}</Badge> : <span className="text-faint">—</span>}</Td>
                  <Td numeric>{a.sellbird.sent ?? 0}</Td>
                  <Td numeric>{a.sellbird.waiting ?? 0}</Td>
                  <Td>{a.sellbird.reply_intent ? <Badge tone={INTENT_TONE[a.sellbird.reply_intent] || 'neutral'}>{humanize(a.sellbird.reply_intent)}</Badge> : <span className="text-faint">—</span>}</Td>
                  <Td><Badge tone={WARMTH_TONE[a.warmth] || 'neutral'}>{a.warmth}</Badge></Td>
                  <Td align="right">
                    <div className="flex justify-end gap-1">
                      {a.website ? (
                        <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => window.open(a.website, '_blank', 'noopener')}>Site</Button>
                      ) : null}
                      {a.excluded ? (
                        <Button size="sm" variant="secondary" icon={Undo2} loading={rowBusy === a.id} onClick={() => decide(a, 'restore')}>Restore</Button>
                      ) : (
                        <Button size="sm" variant="ghost" icon={Ban} loading={rowBusy === a.id} onClick={() => decide(a, 'exclude')}
                          title="Not a fit: LeadOS and Sellbird drop it">Exclude</Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
