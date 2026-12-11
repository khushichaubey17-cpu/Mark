import React, { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRight, Globe, Radar } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../api.js';
import { usd } from '../../lib/format.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Dialog } from '../../ui/Dialog.jsx';
import { Switch } from '../../ui/Field.jsx';
import { Skeleton } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';

const WORKSPACES = [
  { to: '/foreign-deals', icon: Globe, title: 'Foreign Deals', tag: 'International ICP and intent', kbd: 'G F' },
  { to: '/india-monitor', icon: Radar, title: 'India Monitor', tag: 'Openings and expansions', kbd: 'G I' },
  { to: '/monitoring', icon: Activity, title: 'Monitoring', tag: 'Saved searches and budgets', kbd: 'G W' },
];

/** Where discovery beyond a local sweep happens: each is a workspace of its own. */
export function Workspaces() {
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {WORKSPACES.map((w) => (
        <li key={w.to}>
          <Link
            to={w.to}
            className="group flex h-full items-center gap-3 rounded-lg border border-line bg-panel p-4 transition-colors duration-150 hover:border-line-strong hover:bg-raised"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-accent-fg">
              <Icon icon={w.icon} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-semibold tracking-tight text-fg">{w.title}</span>
              <span className="block truncate text-xs text-faint">{w.tag}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-sm font-medium text-muted group-hover:text-fg">
              Open
              <Icon icon={ArrowRight} size={14} className="transition-transform duration-150 group-hover:translate-x-0.5" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Provider switches and rate cards, gathered in one popup. Only integrated
 * adapters can be switched on; everything lives here so the page itself stays
 * about discovery.
 */
export function ProviderPanel({ open, onOpenChange }) {
  const toast = useToast();
  const [providers, setProviders] = useState(null);

  const load = useCallback(() => {
    api
      .listPlatformProviders()
      .then((r) => setProviders(r.providers || []))
      .catch(() => setProviders([]));
  }, []);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const toggle = async (p) => {
    try {
      await api.patchPlatformProvider(p.id, { enabled: !p.enabled });
      toast.success(`${p.name} ${!p.enabled ? 'enabled' : 'disabled'}.`);
      load();
    } catch (e) {
      toast.error(e);
    }
  };

  const enabled = providers?.filter((p) => p.enabled).length ?? 0;
  const total30d = providers?.reduce((acc, p) => acc + (p.spend_30d || 0), 0) ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Providers"
      description="Only integrated adapters can be switched on. Paid search is opt-in. Model calls are metered; charges a provider does not report stay unpriced."
      footer={
        <Button variant="secondary" onClick={() => onOpenChange?.(false)}>
          Done
        </Button>
      }
    >
      {!providers ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-[76px]" />
          ))}
        </div>
      ) : providers.length === 0 ? (
        <p className="text-sm text-muted">No providers are registered on this server.</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              {enabled} of {providers.length} enabled
            </span>
            <span className="tabular">30d total {usd(total30d)}</span>
          </div>
          <ul className="flex flex-col gap-2">
            {providers.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-md border border-line bg-raised p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-fg">{p.name}</span>
                    {!p.implemented ? <Badge tone="neutral">Not integrated</Badge> : null}
                  </div>
                  <div className="tabular truncate text-xs text-muted">
                    {p.unit_type === 'tokens' ? 'Model rates in environment' : usd(p.unit_rate, 4) + ' / ' + p.unit_type}
                  </div>
                  <div className="tabular text-xs text-faint">
                    30d {usd(p.spend_30d)}
                    {p.unpriced_events > 0 ? ' · ' + p.unpriced_events + ' unpriced' : ''}
                  </div>
                </div>
                <Switch
                  checked={Boolean(p.enabled)}
                  disabled={!p.implemented}
                  onChange={() => toggle(p)}
                  label={(p.enabled ? 'Disable ' : 'Enable ') + p.name}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
