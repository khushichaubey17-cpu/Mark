import React from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Activity, ChartColumn, Compass, Globe, Keyboard, LayoutDashboard, PanelLeftClose, PanelLeftOpen, Radar, Search, Settings, SquareKanban, Target } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { QUEUE_KEYS, QUEUES, queueHref } from '../lib/queues.js';
import { MOD } from '../lib/hooks.js';
import { Icon } from '../ui/Icon.jsx';
import { Kbd } from '../ui/Badge.jsx';
import { Tooltip } from '../ui/Tooltip.jsx';
import { useApp, useLeads, useShell } from './context.js';

/** The product mark: three bars falling away - strong offline, fading online. */
export function Mark({ className }) {
  return (
    <svg viewBox="0 0 32 32" className={cx('size-7 shrink-0', className)} role="img" aria-label="Tanz LeadOS">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M9 22.5V9.5" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M15.5 22.5v-7" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".72" />
      <path d="M22 22.5v-2.5" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".45" />
    </svg>
  );
}

function NavItem({ to, icon, label, count, active, collapsed, onNavigate }) {
  const link = (
    <Link
      to={to}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? label : undefined}
      className={cx(
        'group relative flex h-8 items-center gap-2.5 rounded-sm text-sm font-medium transition-colors duration-150',
        collapsed ? 'w-8 justify-center' : 'px-2',
        active ? 'bg-wash-strong text-fg' : 'text-muted hover:bg-wash hover:text-fg'
      )}
    >
      <Icon icon={icon} className={active ? 'text-accent-fg' : 'text-faint group-hover:text-muted'} />
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {count != null ? <span className={cx('tabular text-xs', active ? 'text-muted' : 'text-faint')}>{Number(count).toLocaleString()}</span> : null}
        </>
      )}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip content={count != null ? label + ' · ' + Number(count).toLocaleString() : label} side="right">
      {link}
    </Tooltip>
  );
}

function Group({ label, collapsed, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      {collapsed ? (
        <div className="mx-auto my-1 h-px w-5 bg-line-strong" aria-hidden="true" />
      ) : (
        <div className="px-2 pb-1 pt-3 text-2xs font-medium uppercase tracking-wider text-faint">{label}</div>
      )}
      {children}
    </div>
  );
}

/**
 * The way around the app. Queue counts are live, counted by the server with
 * the same filters the queues use. Collapses to icons to give the board room.
 */
export default function Sidebar() {
  const app = useApp();
  const { counts } = useLeads();
  const { collapsed, toggleSidebar, openPalette, openShortcuts } = useShell();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const queue = QUEUES[params.get('queue')] ? params.get('queue') : 'hot';
  const at = (p) => pathname === p || pathname.startsWith(p + '/');

  return (
    <nav
      aria-label="Main"
      className={cx(
        'flex h-full shrink-0 flex-col border-r border-line bg-panel',
        collapsed ? 'w-(--sidebar-w-collapsed) items-center' : 'w-(--sidebar-w)'
      )}
    >
      <div className={cx('flex h-(--topbar-h) shrink-0 items-center gap-2.5', collapsed ? 'justify-center' : 'pl-3 pr-2')}>
        <Link to="/" aria-label={collapsed ? 'Tanz LeadOS, overview' : undefined} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm">
          <Mark />
          {collapsed ? null : (
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold leading-4 tracking-tight text-fg">Tanz LeadOS</span>
              <span className="block truncate text-2xs leading-4 text-faint">{app.tenant?.name || 'Workspace'}</span>
            </span>
          )}
        </Link>
      </div>

      <div className={cx('shrink-0', collapsed ? 'py-1' : 'px-2 py-1')}>
        {collapsed ? (
          <Tooltip content={'Search or jump to  ·  ' + MOD + ' K'} side="right">
            <button
              type="button"
              aria-label="Search or jump to"
              onClick={openPalette}
              className="flex size-8 items-center justify-center rounded-sm text-muted transition-colors duration-150 hover:bg-wash hover:text-fg"
            >
              <Icon icon={Search} />
            </button>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={openPalette}
            className="flex h-8 w-full items-center gap-2 rounded-sm border border-line bg-raised px-2 text-sm text-faint transition-colors duration-150 hover:border-line-strong hover:text-muted"
          >
            <Icon icon={Search} />
            <span className="flex-1 text-left">Search or jump to</span>
            <Kbd>{MOD} K</Kbd>
          </button>
        )}
      </div>

      <div className={cx('no-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-3', collapsed ? 'items-center pt-1' : 'px-2 pt-1')}>
        <NavItem to="/" icon={LayoutDashboard} label="Overview" active={pathname === '/'} collapsed={collapsed} />

        <Group label="Pipeline" collapsed={collapsed}>
          <NavItem to="/board" icon={SquareKanban} label="Board" count={counts.board} active={at('/board')} collapsed={collapsed} />
        </Group>

        <Group label="Queues" collapsed={collapsed}>
          {QUEUE_KEYS.map((k) => (
            <NavItem
              key={k}
              to={queueHref(k)}
              icon={QUEUES[k].icon}
              label={QUEUES[k].short || QUEUES[k].label}
              count={counts[k]}
              active={at('/review') && queue === k}
              collapsed={collapsed}
            />
          ))}
        </Group>

        <Group label="Sourcing" collapsed={collapsed}>
          <NavItem to="/discovery" icon={Compass} label="Discovery" active={at('/discovery')} collapsed={collapsed} />
          <NavItem to="/foreign-deals" icon={Globe} label="Foreign Deals" active={at('/foreign-deals')} collapsed={collapsed} />
          <NavItem to="/india-monitor" icon={Radar} label="India Monitor" active={at('/india-monitor')} collapsed={collapsed} />
          <NavItem to="/monitoring" icon={Activity} label="Monitoring" active={at('/monitoring')} collapsed={collapsed} />
          <NavItem to="/prospector" icon={Target} label="Prospector" active={at('/prospector')} collapsed={collapsed} />
        </Group>

        <Group label="Insight" collapsed={collapsed}>
          <NavItem to="/analytics" icon={ChartColumn} label="Analytics" active={at('/analytics')} collapsed={collapsed} />
        </Group>
      </div>

      <div className={cx('flex shrink-0 flex-col gap-0.5 border-t border-line py-2', collapsed ? 'items-center' : 'px-2')}>
        <NavItem to="/settings" icon={Settings} label="Settings" active={at('/settings')} collapsed={collapsed} />
        {collapsed ? (
          <>
            <Tooltip content="Keyboard shortcuts  ·  ?" side="right">
              <button type="button" aria-label="Keyboard shortcuts" onClick={openShortcuts} className="flex size-8 items-center justify-center rounded-sm text-muted hover:bg-wash hover:text-fg">
                <Icon icon={Keyboard} className="text-faint" />
              </button>
            </Tooltip>
            <Tooltip content="Expand sidebar  ·  [" side="right">
              <button type="button" aria-label="Expand sidebar" onClick={toggleSidebar} className="flex size-8 items-center justify-center rounded-sm text-muted hover:bg-wash hover:text-fg">
                <Icon icon={PanelLeftOpen} className="text-faint" />
              </button>
            </Tooltip>
          </>
        ) : (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={openShortcuts}
              className="group flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-sm px-2 text-sm font-medium text-muted transition-colors duration-150 hover:bg-wash hover:text-fg"
            >
              <Icon icon={Keyboard} className="text-faint group-hover:text-muted" />
              <span className="flex-1 truncate text-left">Shortcuts</span>
              <Kbd>?</Kbd>
            </button>
            <Tooltip content="Collapse sidebar  ·  [" side="top">
              <button type="button" aria-label="Collapse sidebar" onClick={toggleSidebar} className="flex size-8 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-wash hover:text-fg">
                <Icon icon={PanelLeftClose} className="text-faint" />
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </nav>
  );
}
