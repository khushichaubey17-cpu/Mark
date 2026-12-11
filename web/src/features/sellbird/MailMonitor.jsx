import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Check, Clock, ExternalLink, Inbox, MessageSquare, RefreshCw, Send, X } from 'lucide-react';
import api from '../../api.js';
import { dateTime, timeAgo } from '../../lib/format.js';
import { cx } from '../../lib/cx.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button, IconButton } from '../../ui/Button.jsx';
import { CountUp, StatTile } from '../../ui/Figures.jsx';
import { Card, CardHeader, Callout, EmptyState, Skeleton } from '../../ui/Surface.jsx';
import { SegmentedControl } from '../../ui/Tabs.jsx';
import { useToast } from '../../ui/Toast.jsx';

const INTENT_TONE = { interested: 'good', accepted_offer: 'good', question: 'accent', objection: 'warn', not_interested: 'bad', unsubscribe: 'bad', ooo: 'neutral' };
const STATUS_TONE = { pending_review: 'warn', approved: 'accent', sending: 'accent', sent: 'good', failed: 'bad', rejected: 'neutral', cancelled: 'neutral' };
const STATUS_LABEL = { pending_review: 'To approve', approved: 'Scheduled', sending: 'Sending', sent: 'Sent', failed: 'Failed', rejected: 'Rejected', cancelled: 'Cancelled' };
const humanize = (s) => String(s || '').replace(/_/g, ' ');
const when = (iso) => (iso ? timeAgo(String(iso).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? '' : 'Z')) : '');

function MailRow({ item, active, onClick }) {
  const title = item.name || item.to || 'Unknown';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={cx(
        'flex w-full flex-col gap-1 border-b border-line px-3 py-2.5 text-left transition-colors duration-150 hover:bg-wash focus-visible:bg-wash focus-visible:outline-none',
        active && 'bg-wash'
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{title}</span>
        {item.source === 'leados' ? <Badge tone="neutral">LeadOS</Badge> : null}
        <span className="shrink-0 text-xs text-faint">{when(item.sentAt || item.sendAt || item.updatedAt)}</span>
      </div>
      <div className="truncate text-xs text-muted">{item.company || item.to}</div>
      <div className="truncate text-sm text-fg">{item.subject || (item.thread?.length ? item.thread[item.thread.length - 1].text : '')}</div>
    </button>
  );
}

function Reader({ item, kind, onDecide, busy, dashboardUrl }) {
  if (!item) return <EmptyState compact icon={Inbox} title="Pick an email" />;
  if (kind === 'replies') {
    return (
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-fg">{item.name || item.email}</h3>
          {item.intent ? <Badge tone={INTENT_TONE[item.intent] || 'neutral'}>{humanize(item.intent)}</Badge> : null}
          {item.stage ? <Badge tone="neutral">{humanize(item.stage)}</Badge> : null}
        </div>
        <div className="text-sm text-muted">{[item.company, item.email].filter(Boolean).join(' · ')}</div>
        <div className="flex flex-col gap-2">
          {item.thread.length ? item.thread.map((m, i) => (
            <div key={i} className={cx('max-w-[85%] rounded-md border border-line px-3 py-2 text-sm', m.from === 'prospect' ? 'self-start bg-panel' : 'self-end bg-wash')}>
              <div className="mb-1 text-xs text-faint">{m.from === 'prospect' ? 'Them' : 'Sellbird'}{m.at ? ' · ' + dateTime(m.at) : ''}</div>
              <div className="whitespace-pre-wrap text-fg">{m.text}</div>
            </div>
          )) : <span className="text-sm text-faint">No messages stored.</span>}
        </div>
        <div><Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => window.open(dashboardUrl, '_blank', 'noopener')}>Answer in Sellbird</Button></div>
      </div>
    );
  }
  const pending = item.status === 'pending_review';
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[item.status] || 'neutral'}>{STATUS_LABEL[item.status] || humanize(item.status)}</Badge>
        <Badge tone="neutral">{item.kind === 'reply' ? 'Reply' : `Email ${item.step}`}</Badge>
        {item.sendAt && item.status === 'approved' ? <span className="text-xs text-muted">Goes {dateTime(String(item.sendAt).replace(' ', 'T') + 'Z')}</span> : null}
        {item.sentAt ? <span className="text-xs text-muted">Sent {dateTime(String(item.sentAt).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(item.sentAt) ? '' : 'Z'))}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span><span className="text-faint">To </span><span className="text-fg">{[item.name, item.title].filter(Boolean).join(', ') || item.to}</span></span>
        {item.name ? <span className="text-muted">{item.to}</span> : null}
        {item.emailStatus ? <Badge tone={item.emailStatus === 'verified' ? 'good' : item.emailStatus === 'risky' ? 'warn' : 'neutral'}>{item.emailStatus}</Badge> : null}
      </div>
      {item.company ? <div className="text-sm text-muted">{item.company}</div> : null}
      <h3 className="text-base font-semibold text-fg">{item.subject}</h3>
      <div className="whitespace-pre-wrap rounded-md border border-line bg-panel p-3 text-sm leading-relaxed text-fg">{item.body}</div>
      {item.error ? <Callout tone="bad" title="Not sent">{item.error}</Callout> : null}
      {pending && item.source === 'sellbird' ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={Check} loading={busy === 'approve'} onClick={() => onDecide(item, 'approve')}>Approve</Button>
          <Button size="sm" variant="secondary" icon={X} loading={busy === 'reject'} onClick={() => onDecide(item, 'reject')}>Reject</Button>
          <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => window.open(dashboardUrl, '_blank', 'noopener')}>Edit in Sellbird</Button>
        </div>
      ) : null}
    </div>
  );
}

export default function MailMonitor() {
  const toast = useToast();
  const [mail, setMail] = useState(null);
  const [tab, setTab] = useState('pending');
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setMail(await api.sellbirdMail()); } catch (err) { toast.error(err.message); } finally { setLoading(false); }
  }, [toast]);
  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const lists = useMemo(() => {
    const m = mail || {};
    const sent = [...(m.sent || []), ...(m.leados || []).filter((x) => x.status === 'sent')]
      .sort((a, b) => String(b.sentAt || '').localeCompare(String(a.sentAt || '')));
    const failed = [...(m.failed || []), ...(m.leados || []).filter((x) => x.status === 'failed')];
    return { pending: m.pending || [], scheduled: m.scheduled || [], sent, replies: m.replies || [], failed };
  }, [mail]);

  const dashboardUrl = mail?.dashboardUrl || '';
  const items = lists[tab] || [];
  const current = items.find((x) => x.id === selected) || items[0] || null;

  const decide = async (item, action) => {
    setBusy(action);
    try {
      await api.sellbirdDecide(item.id, action);
      toast.success(action === 'approve' ? 'Approved: it goes in the recipient\'s send window' : 'Rejected');
      setSelected(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };

  const tiles = [
    { key: 'pending', label: 'To approve', icon: Clock, tip: 'Drafts waiting for a person to read and approve' },
    { key: 'scheduled', label: 'Scheduled', icon: CalendarClock, tip: "Approved, going out in the recipient's office hours" },
    { key: 'sent', label: 'Sent', icon: Send, tip: 'Latest emails that left the mailbox, from Sellbird and LeadOS' },
    { key: 'replies', label: 'Replies', icon: MessageSquare, tip: 'Conversations: what they wrote and how Sellbird read it' },
    { key: 'failed', label: 'Failed', icon: AlertTriangle, tip: "Didn't send, rejected or cancelled" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <StatTile key={t.key} icon={t.icon} label={t.label} tip={t.tip}
            value={mail ? <CountUp value={(lists[t.key] || []).length} /> : <Skeleton className="h-8 w-10" />} />
        ))}
      </div>

      {mail && !mail.connected ? (
        <Callout tone="warn" title="Sellbird is offline">Only LeadOS's own sends are shown.</Callout>
      ) : null}
      {mail?.paused ? <Callout tone="warn" title="Sending is paused">{String(mail.paused)}</Callout> : null}

      <Card>
        <CardHeader
          title="Mail"
          icon={Inbox}
          description="Every cold email and reply in one place. Approve or reject Sellbird's drafts here; nothing is sent without that. Approved emails go out in each recipient's office hours. Refreshes every 30 seconds."
          actions={
            <>
              <SegmentedControl
                size="sm"
                value={tab}
                onChange={(v) => { setTab(v); setSelected(null); }}
                label="Mail folder"
                options={tiles.map((t) => ({ value: t.key, label: t.label, count: (lists[t.key] || []).length }))}
              />
              <IconButton size="sm" icon={RefreshCw} label="Refresh" disabled={loading} onClick={load} />
            </>
          }
        />
        <div className="mt-3 grid min-h-96 grid-cols-1 border-t border-line lg:grid-cols-[2fr_3fr]">
          <div className="max-h-[640px] overflow-y-auto border-line lg:border-r">
            {!mail ? <div className="p-3"><Skeleton className="h-40" /></div>
              : items.length ? items.map((item) => (
                <MailRow key={item.source + item.id} item={item} active={current?.id === item.id} onClick={() => setSelected(item.id)} />
              )) : <EmptyState compact icon={Inbox} title="Nothing here" />}
          </div>
          <div className="min-w-0">
            <Reader item={current} kind={tab} onDecide={decide} busy={busy} dashboardUrl={dashboardUrl} />
          </div>
        </div>
      </Card>
    </div>
  );
}
