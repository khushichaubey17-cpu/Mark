import React, { useState } from 'react';
import { ThumbsDown, ThumbsUp, PencilLine } from 'lucide-react';
import api from '../../api.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';
import { useToast } from '../../ui/Toast.jsx';

/** Where a draft came from: a model, or the template fallback (with the reason on hover). */
export function AiMeta({ res, children }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      {res.fallback ? (
        <Tooltip content={res.reason || 'No model answered, so this is the built-in template.'}>
          <Badge tone="warn" tabIndex={0}>
            Template fallback
          </Badge>
        </Tooltip>
      ) : (
        <Badge tone="info">{res.model}</Badge>
      )}
      {res.cached ? <Badge tone="neutral">cached</Badge> : null}
      {res.latencyMs != null ? <span className="tabular">{(res.latencyMs / 1000).toFixed(1)}s</span> : null}
      <span className="flex-1" />
      {children}
    </div>
  );
}

/**
 * Was this draft any use? Three answers, logged against the suggestion. Under
 * 40% "used" on a prompt means the prompt is broken - Analytics shows the rate.
 */
export function Feedback({ suggestionId, onDone }) {
  const toast = useToast();
  const [done, setDone] = useState(null);

  const act = async (action) => {
    try {
      await api.suggestionAction(suggestionId, { action });
      setDone(action);
      onDone?.(action);
    } catch (e) {
      toast.error(e);
    }
  };

  if (done) return <p className="text-xs text-muted">Logged as {done}. Thanks - this is what tunes the prompts.</p>;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted">Was this useful?</span>
      <Button size="sm" icon={ThumbsUp} onClick={() => act('accepted')}>
        Used it
      </Button>
      <Button size="sm" icon={PencilLine} onClick={() => act('edited')}>
        Edited it
      </Button>
      <Button size="sm" variant="ghost" icon={ThumbsDown} onClick={() => act('rejected')}>
        Useless
      </Button>
    </div>
  );
}

/** The heading over a block inside a tab. */
export function BlockTitle({ children, aside }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <h3 className="flex-1 text-2xs font-medium uppercase tracking-wider text-faint">{children}</h3>
      {aside}
    </div>
  );
}

/** A bulleted line of evidence. */
export function Point({ children, tone = 'warn' }) {
  return (
    <li data-tone={tone} className="flex gap-2 text-sm leading-5 text-muted">
      <span className="mt-2 size-1 shrink-0 rounded-full bg-tone" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}
