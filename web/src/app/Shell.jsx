import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { useHotkeys, useStoredState } from '../lib/hooks.js';
import { Icon } from '../ui/Icon.jsx';
import { Skeleton } from '../ui/Surface.jsx';
import { ShellCtx, useApp, useTheme } from './context.js';
import Sidebar from './Sidebar.jsx';
import Topbar from './Topbar.jsx';

const CommandPalette = lazy(() => import('./CommandPalette.jsx'));
const Shortcuts = lazy(() => import('./Shortcuts.jsx'));

/** The one thing that loses every lead at once: a redeploy onto a database that does not survive it. */
function StorageAlert() {
  const app = useApp();
  if (app.storage?.persistent !== false) return null;
  return (
    <div role="alert" className="flex shrink-0 items-start gap-2.5 border-b border-bad/50 bg-bad-soft px-4 py-2.5 text-sm leading-5 text-fg">
      <Icon icon={TriangleAlert} className="mt-0.5 text-bad-fg" />
      <p className="min-w-0 flex-1">
        <strong className="font-semibold text-bad-fg">The next redeploy will erase every lead and sweep.</strong> This database is not on a
        persistent volume. Download a backup now, then add a persistent volume at{' '}
        <code className="rounded-xs bg-wash-strong px-1 py-0.5 text-xs">{app.storage.dataDir || '/var/lib/postgresql/data'}</code> in Coolify,
        redeploy, and restore it.{' '}
        <Link to="/settings?tab=System" className="font-semibold text-bad-fg underline underline-offset-2">
          Back up now
        </Link>
      </p>
    </div>
  );
}

/** Stands in for a page while its code loads. */
export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 pt-6" aria-busy="true">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid grid-cols-2 gap-4 pt-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

/**
 * The frame every page sits in: sidebar, top bar, the storage warning, the
 * scrolling main area, and the global keyboard.
 */
export default function Shell({ children }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { toggle: toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useStoredState('leados.sidebar.collapsed', false);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const mainRef = useRef(null);

  const toggleSidebar = useCallback(() => setCollapsed((c) => !c), [setCollapsed]);
  const openPalette = useCallback(() => setPalette(true), []);
  const openShortcuts = useCallback(() => setShortcuts(true), []);

  // A new page starts at its top.
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [pathname]);

  useHotkeys({
    'mod+k': () => setPalette((o) => !o),
    '?': openShortcuts,
    '[': toggleSidebar,
    'g o': () => navigate('/'),
    'g b': () => navigate('/board'),
    'g r': () => navigate('/review'),
    'g d': () => navigate('/discovery'),
    'g f': () => navigate('/foreign-deals'),
    'g i': () => navigate('/india-monitor'),
    'g w': () => navigate('/monitoring'),
    'g a': () => navigate('/analytics'),
    'g s': () => navigate('/settings'),
    'g t': toggleTheme,
  });

  const shell = useMemo(
    () => ({ collapsed, toggleSidebar, openPalette, openShortcuts, mainRef }),
    [collapsed, toggleSidebar, openPalette, openShortcuts]
  );

  return (
    <ShellCtx.Provider value={shell}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-sm focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:text-on-accent"
      >
        Skip to content
      </a>
      <div className="canvas flex h-full">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <StorageAlert />
          <main id="main" ref={mainRef} tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto outline-none">
            <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
          </main>
        </div>
      </div>
      {palette ? (
        <Suspense fallback={null}>
          <CommandPalette open={palette} onOpenChange={setPalette} />
        </Suspense>
      ) : null}
      {shortcuts ? (
        <Suspense fallback={null}>
          <Shortcuts open={shortcuts} onOpenChange={setShortcuts} />
        </Suspense>
      ) : null}
    </ShellCtx.Provider>
  );
}
