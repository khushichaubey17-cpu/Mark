import React from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, ChevronsUpDown, Keyboard, Monitor, Moon, Settings, Sun } from 'lucide-react';
import { getActingUser, setActingUser } from '../api.js';
import { cx } from '../lib/cx.js';
import { QUEUES } from '../lib/queues.js';
import { Icon } from '../ui/Icon.jsx';
import { Avatar } from '../ui/Avatar.jsx';
import { Badge } from '../ui/Badge.jsx';
import { Tooltip } from '../ui/Tooltip.jsx';
import { Menu, MenuItem, MenuLabel, MenuRadio, MenuSeparator } from '../ui/Menu.jsx';
import { useApp, useShell, useSweeps, useTheme } from './context.js';

/**
 * Label the source that is actually being used. Reading placesMock here was
 * wrong once: it made real OpenStreetMap and Gemini runs read as "Mock leads".
 * "AI recall" and "Mock data" say exactly what they are - nobody at a desk or
 * at a demo should mistake recalled or synthetic leads for verified ones.
 */
const SOURCE_BADGE = {
  combined: { text: 'Luna + Gemini', tone: 'info', why: 'Combined discovery with source evidence and duplicate checks.' },
  maps: { text: 'Google Maps', tone: 'good', why: 'Gemini Maps grounding.' },
  places: { text: 'Google Places', tone: 'good', why: 'Authoritative discovery with ratings and review counts.' },
  osm: { text: 'OpenStreetMap', tone: 'info', why: 'Real mapped businesses, free. No ratings, so leads need a review count before they qualify.' },
  gemini: { text: 'AI recall - unverified', tone: 'warn', why: 'The model is listing businesses from memory. Every lead needs a human check before a rep sees it.' },
  mock: { text: 'Mock data', tone: 'neutral', why: 'Synthetic leads for working on the UI.' },
};

const SETTINGS_TABS = ['Scoring', 'Team', 'Packages', 'Services', 'Providers', 'Jurisdictions', 'System'];

function useCrumbs() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  if (pathname === '/') return [{ label: 'Overview' }];
  if (pathname.startsWith('/board')) return [{ label: 'Pipeline' }, { label: 'Board' }];
  if (pathname.startsWith('/review')) {
    const q = QUEUES[params.get('queue')] ? params.get('queue') : 'hot';
    return [{ label: 'Queues', to: '/review' }, { label: QUEUES[q].label }];
  }
  if (pathname.startsWith('/discovery')) return [{ label: 'Sourcing' }, { label: 'Discovery' }];
  if (pathname.startsWith('/foreign-deals/archive')) return [{ label: 'Sourcing' }, { label: 'Foreign Deals', to: '/foreign-deals' }, { label: 'Archive' }];
  if (pathname.startsWith('/foreign-deals')) return [{ label: 'Sourcing' }, { label: 'Foreign Deals' }];
  if (pathname.startsWith('/india-monitor')) return [{ label: 'Sourcing' }, { label: 'India Monitor' }];
  if (pathname.startsWith('/monitoring')) return [{ label: 'Sourcing' }, { label: 'Monitoring' }];
  if (pathname.startsWith('/analytics')) return [{ label: 'Insight' }, { label: 'Analytics' }];
  if (pathname.startsWith('/settings')) {
    const tab = SETTINGS_TABS.includes(params.get('tab')) ? params.get('tab') : 'Scoring';
    return [{ label: 'Settings', to: '/settings' }, { label: tab }];
  }
  if (pathname.startsWith('/dev/ui')) return [{ label: 'Design system' }];
  return [{ label: 'Not found' }];
}

function SourcePill() {
  const app = useApp();
  const { sweeping, liveRun } = useSweeps();
  const src = SOURCE_BADGE[app.modes.discoverySource] || SOURCE_BADGE.mock;
  // Only while a sweep is running: the source itself is listed on the Discovery page.
  if (!sweeping) return null;
  const progress = liveRun?.progress?.total ? ' ' + (liveRun.progress.done || 0) + '/' + liveRun.progress.total : '';
  return (
    <Tooltip content={src.why + (sweeping ? '\nA sweep is running. Open Discovery to watch it.' : '')} side="bottom">
      <Link to="/discovery" className="rounded-full" aria-label={'Discovery source: ' + src.text + (sweeping ? ', sweep running' : '')}>
        <Badge tone={src.tone} className="h-6 gap-1.5 px-2.5">
          <span className={cx('size-1.5 rounded-full bg-tone', sweeping && 'animate-pulse-soft')} aria-hidden="true" />
          Sweeping
          {progress ? <span className="tabular">{progress}</span> : null}
        </Badge>
      </Link>
    </Tooltip>
  );
}

function UserMenu() {
  const app = useApp();
  const { preference, setTheme } = useTheme();
  const { openShortcuts } = useShell();
  const navigate = useNavigate();
  const actingId = getActingUser();
  const acting = app.users.find((u) => u.id === actingId) || app.currentUser;

  // Whose board and caps you see is decided server-side from this header, so
  // everything on screen has to be fetched again.
  const actAs = (id) => {
    if (id === actingId) return;
    setActingUser(id);
    window.location.reload();
  };

  return (
    <Menu
      trigger={
        <button
          type="button"
          className="flex h-8 items-center gap-2 rounded-sm pl-1 pr-1.5 text-sm transition-colors duration-150 hover:bg-wash-strong data-[state=open]:bg-wash-strong"
        >
          <span className="sr-only">Account menu, acting as </span>
          <Avatar name={acting?.name} title={false} />
          <span className="hidden max-w-36 truncate font-medium text-fg lg:block">{acting?.name || 'No user'}</span>
          <span className="sr-only lg:hidden">{acting?.name || 'nobody'}</span>
          <Icon icon={ChevronsUpDown} className="text-faint" />
        </button>
      }
    >
      <MenuLabel>Acting as</MenuLabel>
      {app.users.map((u) => (
        <MenuRadio key={u.id} value={u.id} current={actingId} onSelect={actAs} hint={String(u.role || '').replace(/_/g, ' ')}>
          {u.name}
        </MenuRadio>
      ))}
      <div className="px-2 pb-1 pt-0.5 text-xs leading-snug text-muted">Swaps whose board and caps you see.</div>
      <MenuSeparator />
      <MenuLabel>Theme</MenuLabel>
      <MenuRadio value="dark" current={preference} onSelect={setTheme}>
        <span className="flex items-center gap-2">
          <Icon icon={Moon} className="text-muted" /> Dark
        </span>
      </MenuRadio>
      <MenuRadio value="light" current={preference} onSelect={setTheme}>
        <span className="flex items-center gap-2">
          <Icon icon={Sun} className="text-muted" /> Light
        </span>
      </MenuRadio>
      <MenuRadio value="system" current={preference} onSelect={setTheme}>
        <span className="flex items-center gap-2">
          <Icon icon={Monitor} className="text-muted" /> System
        </span>
      </MenuRadio>
      <MenuSeparator />
      <MenuItem icon={Keyboard} onSelect={openShortcuts}>
        Keyboard shortcuts
      </MenuItem>
      <MenuItem icon={Settings} onSelect={() => navigate('/settings')}>
        Settings
      </MenuItem>
    </Menu>
  );
}

/** Where you are, what the data is made of, and who you are acting as. */
export default function Topbar() {
  const app = useApp();
  const crumbs = useCrumbs();
  return (
    <header className="flex h-(--topbar-h) shrink-0 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur-sm">
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1 text-sm">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <li key={c.label} className="flex min-w-0 items-center gap-1">
                {i > 0 ? <Icon icon={ChevronRight} className="text-faint" /> : null}
                {c.to && !last ? (
                  <Link to={c.to} className="truncate rounded-xs text-muted hover:text-fg">
                    {c.label}
                  </Link>
                ) : (
                  <span className={cx('truncate', last ? 'font-medium text-fg' : 'text-muted')} aria-current={last ? 'page' : undefined}>
                    {c.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <SourcePill />
      {app.modes.geminiMock ? (
        <Tooltip content="No GEMINI_API_KEY - briefs and messages fall back to templates." side="bottom">
          <Badge tone="neutral" tabIndex={0} className="h-6 px-2.5">
            Template AI
          </Badge>
        </Tooltip>
      ) : null}
      <UserMenu />
    </header>
  );
}
