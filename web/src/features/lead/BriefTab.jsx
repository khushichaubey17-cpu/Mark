import React, { useEffect, useState } from 'react';
import { CalendarClock, MessageCircle, RefreshCw, UserRound } from 'lucide-react';
import api from '../../api.js';
import { useApp } from '../../app/context.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Callout, Card, CopyButton, Skeleton } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { AiMeta, BlockTitle, Feedback } from './ai.jsx';

export function TabSkeleton({ label }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-20" />
      <Skeleton className="h-36" />
      <Skeleton className="h-28" />
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

/**
 * The pre-call brief: one line to remember, what to sell and why, how to open,
 * and the objection to expect. Advice, as distinct from the Research tab's
 * evidence.
 */
export default function BriefTab({ lead, disabled }) {
  const app = useApp();
  const toast = useToast();
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async (force) => {
    setLoading(true);
    try {
      setRes(await api.brief(lead.id, force));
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

  if (loading) return <TabSkeleton label="Reading the lead" />;
  if (!res) return null;
  const o = res.output;
  const pkg = app.packages.find((p) => p.id === o.recommended_package_id);

  return (
    <div className="flex flex-col gap-4">
      <AiMeta res={res}>
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => load(true)}>
          Regenerate
        </Button>
      </AiMeta>

      {disabled ? <Callout tone="bad">Verify this business before using any of this.</Callout> : null}

      <figure className="border-l-2 border-accent pl-4">
        <BlockTitle>The one-liner</BlockTitle>
        <blockquote className="text-lg leading-relaxed tracking-tight text-fg">{o.headline}</blockquote>
      </figure>

      <Card className="p-4">
        <BlockTitle>What to sell them</BlockTitle>
        <ul className="flex flex-col gap-3">
          {(o.gaps || []).map((g, i) => (
            <li key={i} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">{g.gap}</span>
                <Badge tone="accent">{g.service}</Badge>
              </div>
              <p className="text-sm leading-snug text-muted">{g.why_it_matters}</p>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line pt-3">
          <span className="text-xs text-muted">Recommended</span>
          <span className="text-sm font-medium text-fg">{pkg?.name || o.recommended_package_id}</span>
          <span className="tabular text-sm font-semibold text-fg">{o.price_band}</span>
        </div>
      </Card>

      <Card className="p-4">
        <BlockTitle aside={<CopyButton text={o.opener} />}>Opener</BlockTitle>
        <p className="whitespace-pre-wrap text-md leading-relaxed text-fg">{o.opener}</p>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted">
          <li className="flex items-center gap-1.5">
            <Icon icon={UserRound} className="text-faint" />
            Ask for: <span className="text-fg">{o.decision_maker}</span>
          </li>
          <li className="flex items-center gap-1.5">
            <Icon icon={MessageCircle} className="text-faint" />
            <span className="text-fg">{o.best_channel}</span>
          </li>
          <li className="flex items-center gap-1.5">
            <Icon icon={CalendarClock} className="text-faint" />
            <span className="text-fg">{o.best_time}</span>
          </li>
        </ul>
      </Card>

      <Card className="p-4">
        <BlockTitle aside={<CopyButton text={o.objection_response} label="Copy reply" />}>Expect this objection</BlockTitle>
        <p className="text-md font-medium leading-relaxed text-fg">“{o.objection_to_expect}”</p>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{o.objection_response}</p>
        {o.do_not_say ? (
          <Callout tone="bad" className="mt-3">
            {o.do_not_say}
          </Callout>
        ) : null}
      </Card>

      <Feedback suggestionId={res.id} />
    </div>
  );
}
