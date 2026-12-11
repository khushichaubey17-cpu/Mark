import React, { useEffect, useState } from 'react';
import { MessageCircle, RefreshCw } from 'lucide-react';
import api from '../../api.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Callout, Card, CopyButton } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { AiMeta, BlockTitle, Feedback } from './ai.jsx';
import { TabSkeleton } from './BriefTab.jsx';

/** An outgoing chat bubble: right-aligned, tinted, with its own little tail. */
function Bubble({ children, className, label }) {
  return (
    <div className="flex flex-col items-end gap-1">
      {label ? <span className="pr-1 text-2xs font-medium uppercase tracking-wider text-faint">{label}</span> : null}
      <div className={'relative max-w-[92%] rounded-xl rounded-br-xs border border-good/25 bg-good-soft px-3.5 py-2.5 ' + (className || '')}>{children}</div>
    </div>
  );
}

/**
 * The first WhatsApp message, drafted and editable, shown the way it will
 * arrive. Nothing here sends: "Open in WhatsApp" opens your own WhatsApp with
 * the text ready and you press send, which is what keeps the number safe.
 */
export default function MessageTab({ lead, disabled }) {
  const toast = useToast();
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');

  const load = async (force) => {
    setLoading(true);
    try {
      const r = await api.whatsapp(lead.id, force);
      setRes(r);
      setText(r.output.message || '');
    } catch (e) {
      toast.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id]);

  if (loading) return <TabSkeleton label="Writing" />;
  if (!res) return null;

  const edited = text !== res.output.message;
  // The server's pick: their mobile, or the WhatsApp number on their own site,
  // already in international form. The raw phone field is not dialable as-is.
  const to = res.whatsappTo || lead.phone_normalized;
  const link = to ? 'https://wa.me/' + to.replace(/\D/g, '') + '?text=' + encodeURIComponent(text) : null;
  const blocked = !link || disabled;
  const logUse = () => api.suggestionAction(res.id, { action: edited ? 'edited' : 'accepted', editedText: edited ? text : null }).catch(() => {});

  return (
    <div className="flex flex-col gap-4">
      <AiMeta res={res}>
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => load(true)}>
          Rewrite
        </Button>
      </AiMeta>

      {!res.canSend ? <Callout tone="bad">{res.blockedReason}</Callout> : null}
      {disabled ? <Callout tone="bad">Verify this business before messaging.</Callout> : null}

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <span className="flex size-7 items-center justify-center rounded-full bg-good-soft text-good-fg">
            <Icon icon={MessageCircle} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-fg">{lead.name}</div>
            <div className="tabular truncate text-xs text-muted">{to ? 'WhatsApp to ' + to : 'No WhatsApp number on file'}</div>
          </div>
          {edited ? <Badge tone="accent">edited</Badge> : null}
        </div>

        <div className="flex flex-col gap-4 bg-bg px-4 py-4">
          <Bubble label="First message" className="w-full">
            <label className="sr-only" htmlFor="wa-first-message">
              First message
            </label>
            <textarea
              id="wa-first-message"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="block min-h-12 w-full resize-none bg-transparent text-md leading-relaxed text-fg outline-none [field-sizing:content] placeholder:text-faint"
              placeholder="Write the first message"
            />
          </Bubble>
          {res.output.follow_up_if_no_reply ? (
            <Bubble label="If they do not reply (3 days)" className="opacity-80">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">{res.output.follow_up_if_no_reply}</p>
            </Bubble>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          <Button
            variant="primary"
            size="sm"
            icon={MessageCircle}
            href={blocked ? undefined : link}
            disabled={blocked}
            target="_blank"
            rel="noreferrer"
            onClick={blocked ? undefined : logUse}
          >
            Open in WhatsApp
          </Button>
          <CopyButton text={text} label="Copy message" variant="secondary" />
          {res.output.follow_up_if_no_reply ? <CopyButton text={res.output.follow_up_if_no_reply} label="Copy follow-up" /> : null}
        </div>
        <p className="border-t border-line px-4 py-2.5 text-xs leading-snug text-muted">
          This opens your own WhatsApp with the text ready. You press send - no automated sending, which is what keeps the number safe.
        </p>
      </Card>

      {res.output.why_this_angle ? (
        <Card className="p-4">
          <BlockTitle>Why this angle</BlockTitle>
          <p className="text-sm leading-relaxed text-muted">{res.output.why_this_angle}</p>
        </Card>
      ) : null}

      <Feedback suggestionId={res.id} />
    </div>
  );
}
