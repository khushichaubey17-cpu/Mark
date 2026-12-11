import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as D from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import {
  Activity, Archive, Building2, ChartColumn, Compass, CornerDownLeft, Globe, Keyboard, LayoutDashboard, Moon, PanelLeft, Play, Radar, Search, Settings, SquareKanban, Sun,
} from 'lucide-react';
import api from '../api.js';
import { cx } from '../lib/cx.js';
import { QUEUE_KEYS, QUEUES, queueHref } from '../lib/queues.js';
import { dealBand, tierTone } from '../lib/bands.js';
import { Icon, Spinner } from '../ui/Icon.jsx';
import { Kbd } from '../ui/Badge.jsx';
import { ScoreChip } from '../ui/Figures.jsx';
import { keepOpenForToasts } from '../ui/Dialog.jsx';
import { useLeads, useShell, useTheme } from './context.js';

const SETTINGS_TABS = ['Scoring', 'Team', 'Packages', 'Services', 'Providers', 'Jurisdictions', 'System'];

const ITEM =
  'flex min-h-10 cursor-pointer items-center gap-3 rounded-sm px-2.5 py-1.5 text-sm text-fg outline-none data-[selected=true]:bg-wash-strong';

function Row({ icon, label, hint, right, onSelect, value }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className={ITEM}>
      <Icon icon={icon} className="text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint ? <span className="block truncate text-xs text-muted">{hint}</span> : null}
      </span>
      {right}
    </Command.Item>
  );
}

const HEADING =
  '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-2xs ' +
  '[&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-faint';

/**
 * Ctrl/Cmd+K: go anywhere, open any queue, find a lead by name and open it,
 * start a sweep, switch theme. Commands are filtered here; leads are searched
 * by the server, a beat after typing stops, and an older answer can never land
 * on top of a newer one.
 */
export default function CommandPalette({ open, onOpenChange }) {
  const navigate = useNavigate();
  const { counts, openLead } = useLeads();
  const { toggleSidebar, openShortcuts } = useShell();
  const { resolved, toggle: toggleTheme } = useTheme();

  const [search, setSearch] = useState('');
  const [leads, setLeads] = useState([]);
  const [searching, setSearching] = useState(false);
  const inFlight = useRef(null);

  const term = search.trim();

  useEffect(() => {
    inFlight.current?.abort();
    if (term.length < 2) {
      setLeads([]);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      const ctrl = new AbortController();
      inFlight.current = ctrl;
      try {
        const rows = await api.listLeads({ search: term, limit: 8, includeDisqualified: 'true', sort: 'deal' }, ctrl.signal);
        if (!ctrl.signal.aborted) setLeads(rows);
      } catch {
        /* a failed search just shows no leads */
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => () => inFlight.current?.abort(), []);

  const go = (path) => () => {
    onOpenChange(false);
    navigate(path);
  };
  const act = (fn) => () => {
    onOpenChange(false);
    fn();
  };

  const groups = useMemo(() => {
    const all = [
      {
        heading: 'Go to',
        items: [
          { icon: LayoutDashboard, label: 'Overview', keys: 'home dashboard start', kbd: ['G', 'O'], run: go('/') },
          { icon: SquareKanban, label: 'Board', keys: 'pipeline kanban stages deals', kbd: ['G', 'B'], count: counts.board, run: go('/board') },
          { icon: Compass, label: 'Discovery', keys: 'sweep find businesses area source', kbd: ['G', 'D'], run: go('/discovery') },
          { icon: Globe, label: 'Foreign Deals', keys: 'international intent icp prospects global search', kbd: ['G', 'F'], run: go('/foreign-deals') },
          { icon: Radar, label: 'India Monitor', keys: 'india openings launches expansions radar', kbd: ['G', 'I'], run: go('/india-monitor') },
          { icon: Activity, label: 'Monitoring', keys: 'monitors saved searches watch recurring budget', kbd: ['G', 'W'], run: go('/monitoring') },
          { icon: Archive, label: 'Foreign Deals archive', keys: 'legacy history old deals reddit hacker news', run: go('/foreign-deals/archive') },
          { icon: ChartColumn, label: 'Analytics', keys: 'funnel conversion win rate reps charts', kbd: ['G', 'A'], run: go('/analytics') },
          { icon: Settings, label: 'Settings', keys: 'preferences configuration', kbd: ['G', 'S'], run: go('/settings') },
        ],
      },
      {
        heading: 'Queues',
        items: QUEUE_KEYS.map((k) => ({
          icon: QUEUES[k].icon,
          label: QUEUES[k].label,
          keys: 'queue review ' + k,
          count: counts[k],
          run: go(queueHref(k)),
        })),
      },
      {
        heading: 'Actions',
        items: [
          { icon: Play, label: 'Start a sweep', keys: 'discovery run new find leads', run: go('/discovery') },
          { icon: Globe, label: 'Find international opportunities', keys: 'search icp intent foreign scan', run: go('/foreign-deals') },
          {
            icon: resolved === 'dark' ? Sun : Moon,
            label: resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
            keys: 'theme dark light mode appearance projector',
            kbd: ['G', 'T'],
            run: act(toggleTheme),
          },
          { icon: PanelLeft, label: 'Toggle sidebar', keys: 'collapse expand navigation', kbd: ['['], run: act(toggleSidebar) },
          { icon: Keyboard, label: 'Keyboard shortcuts', keys: 'help keys hotkeys', kbd: ['?'], run: act(openShortcuts) },
        ],
      },
      {
        heading: 'Settings',
        items: SETTINGS_TABS.map((t) => ({
          icon: Settings,
          label: 'Settings: ' + t,
          keys: t === 'System' ? 'backup restore status brand voice cleanup' : t === 'Team' ? 'users reps caps' : t.toLowerCase(),
          run: go('/settings?tab=' + t),
        })),
      },
    ];
    if (!term) return all.slice(0, 3);
    const words = term.toLowerCase().split(/\s+/);
    return all
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => {
          const hay = (it.label + ' ' + it.keys + ' ' + g.heading).toLowerCase();
          return words.every((w) => hay.includes(w));
        }),
      }))
      .filter((g) => g.items.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, counts, resolved]);

  const nothing = term.length >= 2 && !searching && !leads.length && !groups.length;

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[100] bg-scrim data-[state=open]:animate-fade-in" />
        <D.Content
          onPointerDownOutside={keepOpenForToasts}
          className="fixed left-1/2 top-[14vh] z-[100] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-xl bg-overlay shadow-overlay outline-none data-[state=open]:animate-pop-in"
        >
          <D.Title className="sr-only">Command palette</D.Title>
          <D.Description className="sr-only">Search for a page, a queue, an action or a lead.</D.Description>
          <Command shouldFilter={false} loop label="Command palette">
            <div className="flex h-12 items-center gap-3 border-b border-line px-4">
              {searching ? <Spinner className="text-muted" label="Searching leads" /> : <Icon icon={Search} className="text-faint" />}
              <Command.Input
                autoFocus
                value={search}
                onValueChange={setSearch}
                placeholder="Search leads, or jump to a page or queue"
                className="h-full min-w-0 flex-1 bg-transparent text-md text-fg outline-none placeholder:text-faint"
              />
              <Kbd>Esc</Kbd>
            </div>
            <Command.List className="max-h-[min(440px,60vh)] overflow-y-auto p-1.5">
              {nothing ? <div className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{term}”.</div> : null}

              {leads.length > 0 ? (
                <Command.Group heading="Leads" className={HEADING}>
                  {leads.map((l) => (
                    <Row
                      key={l.id}
                      value={'lead ' + l.id}
                      icon={Building2}
                      label={l.name}
                      hint={[l.category, l.locality || l.address, l.discoveryMeta?.label].filter(Boolean).join(' · ')}
                      onSelect={act(() => openLead(l.id))}
                      right={
                        <span className="flex shrink-0 items-center gap-1">
                          <ScoreChip label="Opp" value={l.score} tone={tierTone(l.tier)} />
                          {l.deal || l.deal_score ? <ScoreChip label="Deal" value={l.deal?.score ?? l.deal_score} tone={dealBand(l.deal, l.deal_score)} /> : null}
                        </span>
                      }
                    />
                  ))}
                </Command.Group>
              ) : null}

              {groups.map((g) => (
                <Command.Group key={g.heading} heading={g.heading} className={HEADING}>
                  {g.items.map((it) => (
                    <Row
                      key={g.heading + it.label}
                      value={g.heading + ' ' + it.label}
                      icon={it.icon}
                      label={it.label}
                      onSelect={it.run}
                      right={
                        <span className="flex shrink-0 items-center gap-1.5">
                          {it.count != null ? <span className="tabular text-xs text-muted">{Number(it.count).toLocaleString()}</span> : null}
                          {(it.kbd || []).map((k) => (
                            <Kbd key={k}>{k}</Kbd>
                          ))}
                        </span>
                      }
                    />
                  ))}
                </Command.Group>
              ))}
            </Command.List>
            <div className={cx('flex h-9 items-center gap-4 border-t border-line px-4 text-xs text-muted')}>
              <span className="flex items-center gap-1.5">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> to move
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>
                  <Icon icon={CornerDownLeft} />
                </Kbd>
                to open
              </span>
              <span className="ml-auto">Type two letters to search leads</span>
            </div>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
