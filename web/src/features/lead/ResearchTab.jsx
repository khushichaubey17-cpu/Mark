import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import api from '../../api.js';
import { hostOf } from '../../lib/format.js';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Callout, Card, KV, KVRow } from '../../ui/Surface.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { BlockTitle, Point } from './ai.jsx';
import { TabSkeleton } from './BriefTab.jsx';

const LINK = 'text-accent-fg underline-offset-2 hover:underline';

/** A cited source: the site's own icon, its host, and the page title on hover. */
function SourceChip({ source }) {
  const host = hostOf(source.uri);
  const [broken, setBroken] = useState(false);
  return (
    <Tooltip content={source.title || source.uri}>
      <a
        href={source.uri}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-7 max-w-64 items-center gap-1.5 rounded-full border border-line-strong pl-1.5 pr-2.5 text-xs text-fg transition-colors duration-150 hover:bg-wash-strong"
      >
        {broken ? (
          <span className="flex size-4 items-center justify-center rounded-full bg-wash-strong text-[9px] font-semibold uppercase text-muted" aria-hidden="true">
            {host[0]}
          </span>
        ) : (
          <img
            src={'https://www.google.com/s2/favicons?sz=32&domain=' + encodeURIComponent(host)}
            alt=""
            width="16"
            height="16"
            loading="lazy"
            onError={() => setBroken(true)}
            className="size-4 rounded-xs"
          />
        )}
        <span className="truncate">{host}</span>
      </a>
    </Tooltip>
  );
}

/**
 * What the web actually says about this business, with citations.
 *
 * Shown separately from the brief because it is evidence rather than advice - a
 * rep about to repeat a claim on a call should be able to click through to
 * where it came from.
 */
export default function ResearchTab({ lead, onChanged }) {
  const toast = useToast();
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async (force) => {
    setLoading(true);
    try {
      setRes(await api.research(lead.id, force));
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

  if (loading) return <TabSkeleton label="Searching the web" />;
  if (!res) return null;

  const o = res.output || {};
  const dp = o.digital_presence || {};

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
        {res.grounded ? (
          <Badge tone="good">grounded in {res.sources?.length || 0} sources</Badge>
        ) : (
          <Tooltip content={res.reason || 'Search grounding did not run for this lead.'}>
            <Badge tone="warn" tabIndex={0}>
              not grounded
            </Badge>
          </Tooltip>
        )}
        {res.cached ? <Badge tone="neutral">cached</Badge> : null}
        {o.confidence ? <Badge tone="neutral">{o.confidence} confidence</Badge> : null}
        {res.latencyMs != null ? <span className="tabular">{(res.latencyMs / 1000).toFixed(1)}s</span> : null}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => load(true)}>
          Re-research
        </Button>
      </div>

      {!res.grounded ? (
        <Callout tone="bad">
          Search grounding is unavailable, so nothing here was verified against the web.
          {res.reason ? ' ' + res.reason : ''}
        </Callout>
      ) : null}

      {o.summary ? (
        <Card className="p-4">
          <BlockTitle>What they actually are</BlockTitle>
          <p className="text-sm leading-relaxed text-fg">{o.summary}</p>
        </Card>
      ) : null}

      {(o.size_signals || []).length > 0 ? (
        <Card className="p-4">
          <BlockTitle>Scale</BlockTitle>
          <ul className="flex flex-col gap-1">
            {o.size_signals.map((x, i) => (
              <Point key={i} tone="info">
                {x}
              </Point>
            ))}
          </ul>
        </Card>
      ) : null}

      {dp.website || dp.instagram || dp.facebook ? (
        <Card className="p-4">
          <BlockTitle>Digital presence found</BlockTitle>
          <KV>
            {dp.website ? (
              <KVRow label="Website">
                <a href={dp.website} target="_blank" rel="noreferrer" className={LINK}>
                  {dp.website}
                </a>
              </KVRow>
            ) : null}
            {dp.instagram ? (
              <KVRow label="Instagram">
                <a href={'https://instagram.com/' + String(dp.instagram).replace('@', '')} target="_blank" rel="noreferrer" className={LINK}>
                  {dp.instagram}
                </a>
                {dp.followers_estimate ? ' · about ' + dp.followers_estimate + ' followers' : ''}
              </KVRow>
            ) : null}
            {dp.facebook ? <KVRow label="Facebook">{dp.facebook}</KVRow> : null}
          </KV>
          {dp.website && lead.website_status === 'unknown' ? (
            <Button
              size="sm"
              variant="primary"
              className="mt-3"
              onClick={async () => {
                try {
                  await api.patchLead(lead.id, { website: dp.website });
                  toast.success('Website saved and rescored.');
                  onChanged?.();
                } catch (e) {
                  toast.error(e);
                }
              }}
            >
              Save this as their website
            </Button>
          ) : null}
        </Card>
      ) : null}

      {(o.services || []).length > 0 ? (
        <Card className="p-4">
          <BlockTitle>What they sell</BlockTitle>
          <ul className="flex flex-wrap gap-1.5">
            {o.services.map((x, i) => (
              <li key={i}>
                <Badge variant="outline">{x}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {(o.recent || []).length > 0 ? (
        <Card className="p-4">
          <BlockTitle>Recent</BlockTitle>
          <ul className="flex flex-col gap-1">
            {o.recent.map((x, i) => (
              <Point key={i} tone="info">
                {x}
              </Point>
            ))}
          </ul>
        </Card>
      ) : null}

      {o.buying_trigger ? (
        <Callout tone="good" title="Why now:">
          {o.buying_trigger}
        </Callout>
      ) : null}

      {(res.sources || []).length > 0 ? (
        <Card className="p-4">
          <BlockTitle>Sources</BlockTitle>
          <ul className="flex flex-wrap gap-1.5">
            {res.sources.map((s, i) => (
              <li key={i}>
                <SourceChip source={s} />
              </li>
            ))}
          </ul>
          {(res.queries || []).length > 0 ? <p className="mt-3 text-xs leading-snug text-muted">Searched: {res.queries.join(' · ')}</p> : null}
        </Card>
      ) : null}
    </div>
  );
}
