import React, { useMemo, useState } from 'react';
import { ArrowRight, Footprints, Mail, MessageCircle, Phone, Sparkles, StickyNote, Users } from 'lucide-react';
import api from '../../api.js';
import { useApp } from '../../app/context.js';
import { dateTime, humanize } from '../../lib/format.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Textarea } from '../../ui/Field.jsx';
import { SegmentedControl } from '../../ui/Tabs.jsx';
import { Card, EmptyState } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { BlockTitle, Point } from './ai.jsx';

const TYPES = [
  { value: 'call', label: 'Call', icon: Phone },
  { value: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { value: 'email', label: 'Email', icon: Mail },
  { value: 'meeting', label: 'Meeting', icon: Users },
  { value: 'visit', label: 'Visit', icon: Footprints },
  { value: 'note', label: 'Note', icon: StickyNote },
];
const TYPE_ICON = Object.fromEntries(TYPES.map((t) => [t.value, t.icon]));

/**
 * What happened with this lead, newest first: every logged call, message and
 * visit, and every stage change, on one line of time. Logging an activity is
 * also what lets a lead move forward on the board.
 */
export default function ActivityTab({ lead, onChanged }) {
  const app = useApp();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [type, setType] = useState('call');
  const [busy, setBusy] = useState(false);
  const [extracted, setExtracted] = useState(null);

  const submit = async (withAi) => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      if (withAi) {
        const r = await api.extractNote(lead.id, { note, type });
        setExtracted(r.output);
        toast.success('Logged and structured.');
      } else {
        await api.logActivity(lead.id, { type, body: note });
        toast.success('Logged.');
      }
      setNote('');
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const stageLabel = useMemo(() => Object.fromEntries(app.stages.map((s) => [s.id, s.label])), [app.stages]);

  // Activities and stage changes are two tables; a person reads them as one story.
  const timeline = useMemo(() => {
    const items = [
      ...(lead.activities || []).map((a) => ({ kind: 'activity', id: 'a' + a.id, at: a.occurred_at, a })),
      ...(lead.history || []).map((h) => ({ kind: 'stage', id: 'h' + h.id, at: h.at, h })),
    ];
    return items.sort((x, y) => new Date(y.at) - new Date(x.at));
  }, [lead.activities, lead.history]);

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <BlockTitle>Log what happened</BlockTitle>
        <SegmentedControl label="Activity type" value={type} onChange={setType} options={TYPES} size="sm" />
        <Textarea
          className="mt-3"
          aria-label="What happened"
          placeholder="Spoke to the owner. Said they get most work by referral but lose younger customers who search online. Budget is tight..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" icon={Sparkles} onClick={() => submit(true)} loading={busy} disabled={busy || !note.trim()}>
            {busy ? 'Working' : 'Log and extract'}
          </Button>
          <Button size="sm" onClick={() => submit(false)} disabled={busy || !note.trim()}>
            Log only
          </Button>
        </div>
        <p className="mt-2 text-xs leading-snug text-muted">Extract pulls out objections, budget signal and the next date so you never re-read a note.</p>
      </Card>

      {extracted ? (
        <Card className="p-4">
          <BlockTitle>Extracted</BlockTitle>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="info">{extracted.budget_signal}</Badge>
            <Badge tone="accent">{extracted.buying_signal}</Badge>
            <Badge tone={extracted.sentiment === 'positive' ? 'good' : extracted.sentiment === 'negative' ? 'bad' : 'neutral'}>{extracted.sentiment}</Badge>
            <Badge tone="neutral">{extracted.outcome}</Badge>
          </div>
          {(extracted.objections || []).length > 0 ? (
            <>
              <div className="mt-3 text-xs text-muted">Objections</div>
              <ul className="mt-1 flex flex-col gap-1">
                {extracted.objections.map((o, i) => (
                  <Point key={i}>{o}</Point>
                ))}
              </ul>
            </>
          ) : null}
          <p className="mt-3 border-t border-line pt-3 text-sm text-fg">
            <strong className="font-semibold">Next:</strong> {extracted.next_step}{' '}
            <span className="text-muted">(in {extracted.next_due_in_days} days)</span>
          </p>
        </Card>
      ) : null}

      <section>
        <BlockTitle>History</BlockTitle>
        {timeline.length === 0 ? (
          <EmptyState compact icon={Phone} title="Nothing logged yet">
            Log the first call above. A lead cannot move forward on the board until something has been logged.
          </EmptyState>
        ) : (
          <ol className="relative flex flex-col gap-4 pl-1 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-line-strong">
            {timeline.map((item) =>
              item.kind === 'activity' ? (
                <li key={item.id} className="relative flex gap-3">
                  <span className="z-[1] flex size-[30px] shrink-0 items-center justify-center rounded-full border border-line-strong bg-raised text-muted">
                    <Icon icon={TYPE_ICON[item.a.type] || StickyNote} />
                  </span>
                  <div className="min-w-0 flex-1 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="font-medium capitalize text-fg">{item.a.type}</span>
                      {item.a.outcome ? <Badge tone="info">{humanize(item.a.outcome)}</Badge> : null}
                      <span className="flex-1" />
                      <time className="tabular text-xs text-muted" dateTime={item.a.occurred_at}>
                        {dateTime(item.a.occurred_at)}
                      </time>
                    </div>
                    {item.a.body ? <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-muted">{item.a.body}</p> : null}
                  </div>
                </li>
              ) : (
                <li key={item.id} className="relative flex gap-3">
                  <span className="z-[1] flex size-[30px] shrink-0 items-center justify-center rounded-full border border-accent/40 bg-accent-soft text-accent-fg">
                    <Icon icon={ArrowRight} />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 pt-1 text-sm">
                    <span className="text-muted">Moved</span>
                    <span className="text-muted">{stageLabel[item.h.from_stage] || item.h.from_stage || 'new'}</span>
                    <Icon icon={ArrowRight} className="text-faint" />
                    <span className="font-medium text-fg">{stageLabel[item.h.to_stage] || item.h.to_stage}</span>
                    <span className="flex-1" />
                    <time className="tabular text-xs text-muted" dateTime={item.h.at}>
                      {dateTime(item.h.at)}
                    </time>
                  </div>
                </li>
              )
            )}
          </ol>
        )}
      </section>
    </div>
  );
}
