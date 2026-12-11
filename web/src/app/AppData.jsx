import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ServerCrash } from 'lucide-react';
import api, { getActingUser, setActingUser } from '../api.js';
import { AppCtx } from './context.js';
import { Button } from '../ui/Button.jsx';
import { EmptyState, Skeleton } from '../ui/Surface.jsx';

/** The shape of the app while the first request is in flight, so nothing jumps when it lands. */
function ShellSkeleton() {
  return (
    <div className="canvas flex h-full" aria-busy="true" aria-label="Loading Tanz LeadOS">
      <div className="hidden w-(--sidebar-w) shrink-0 flex-col gap-2 border-r border-line bg-panel p-3 md:flex">
        <Skeleton className="h-8 w-36" />
        <Skeleton className="mt-2 h-8 w-full" />
        {[72, 56, 88, 64, 80, 60, 76, 68].map((w, i) => (
          <Skeleton key={i} className={'h-7 ' + (i % 2 ? 'w-40' : 'w-32')} />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-(--topbar-h) shrink-0 border-b border-line" />
        <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 pt-6">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="grid grid-cols-2 gap-4 pt-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      </div>
    </div>
  );
}

function ApiDown({ error, onRetry }) {
  return (
    <div className="canvas grid h-full place-items-center overflow-y-auto">
      <EmptyState
        icon={ServerCrash}
        title="Cannot reach the API"
        action={
          <Button variant="primary" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        {error.message}
        <span className="mt-3 block text-faint">
          Start Postgres with <code className="rounded-xs bg-wash-strong px-1 py-0.5 text-xs text-fg">docker compose up -d</code>, then run{' '}
          <code className="rounded-xs bg-wash-strong px-1 py-0.5 text-xs text-fg">npm run setup</code> and{' '}
          <code className="rounded-xs bg-wash-strong px-1 py-0.5 text-xs text-fg">npm run dev</code> in{' '}
          <code className="rounded-xs bg-wash-strong px-1 py-0.5 text-xs text-fg">/server</code>.
        </span>
      </EmptyState>
    </div>
  );
}

/** Kick off bootstrap immediately on module evaluation instead of waiting for first mount. */
let initialBootstrap = api.bootstrap();
initialBootstrap.catch(() => {});

/** Loads everything the dropdowns need in one call, and offers `reload` for when settings change. */
export function AppDataProvider({ children }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      const pending = initialBootstrap;
      initialBootstrap = null;
      const d = await (pending || api.bootstrap());
      setData(d);
      setError(null);
      // A remembered user that no longer exists (a restore brings back the
      // backup's users) is replaced, not kept as a header nobody matches.
      const acting = getActingUser();
      if (d.currentUser && (!acting || !d.users.some((u) => u.id === acting))) setActingUser(d.currentUser.id);
    } catch (e) {
      setError(e);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const value = useMemo(() => (data ? { ...data, reload } : null), [data, reload]);

  if (error) return <ApiDown error={error} onRetry={reload} />;
  if (!value) return <ShellSkeleton />;
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
