import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api.js';
import { QUEUE_KEYS, QUEUES, queueParams } from '../lib/queues.js';
import { useInterval } from '../lib/hooks.js';
import { LeadsCtx } from './context.js';

const LeadDrawer = lazy(() => import('../features/lead/LeadDrawer.jsx'));

/** What the board holds: approved, qualified, not disqualified. Counted, never listed. */
const BOARD_PARAMS = { status: 'approved', discoveryStatus: 'qualified' };

/**
 * Lead state the whole app shares.
 *
 * Counts: one number per queue and one for the board, counted by the server
 * with the same filters the lists use. Refreshed on load, when the window
 * regains focus, every 90 seconds, and whenever something reports a change.
 *
 * The open lead lives in the URL (`?lead=`), so the back button closes the
 * drawer and a pasted link opens the same record.
 */
export function LeadsProvider({ children }) {
  const [counts, setCounts] = useState({});
  const [params, setParams] = useSearchParams();
  const leadId = params.get('lead');
  const location = useLocation();
  const navigate = useNavigate();

  const inFlight = useRef(null);
  const refreshCounts = useCallback(async () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    try {
      const [board, accounts, ...queues] = await Promise.all([
        api.leadCount(BOARD_PARAMS, ctrl.signal),
        api.listAccounts({ limit: 1, review: '1' }, ctrl.signal).catch(() => null),
        ...QUEUE_KEYS.map((k) => (QUEUES[k].isPlatform ? null : api.leadCount(queueParams(k, 'no_app'), ctrl.signal))),
      ]);
      if (ctrl.signal.aborted) return;
      const next = { board: board.count };
      QUEUE_KEYS.forEach((k, i) => {
        // The platform queue lists accounts awaiting review, not leads; the server counts them.
        next[k] = QUEUES[k].isPlatform ? (accounts ? Number(accounts.count ?? (accounts.accounts || []).length) : null) : queues[i].count;
      });
      setCounts(next);
    } catch (e) {
      /* a failed count leaves the last good numbers in place */
    }
  }, []);

  const listeners = useRef(new Set());
  const subscribe = useCallback((fn) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);
  const notify = useCallback(() => {
    refreshCounts();
    for (const fn of [...listeners.current]) fn();
  }, [refreshCounts]);

  useEffect(() => {
    // Yield initial HTTP/1.1 sockets to the active route's primary API request before refreshing sidebar counts.
    const timer = setTimeout(refreshCounts, 100);
    const onFocus = () => refreshCounts();
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
      inFlight.current?.abort();
    };
  }, [refreshCounts]);
  useInterval(refreshCounts, 90000);

  // Opening pushes a history entry, so Back closes the drawer. Closing steps
  // back over that entry when we made it, and otherwise (a pasted link) just
  // drops the param in place.
  const openLead = useCallback(
    (id) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.set('lead', id);
          return next;
        },
        { state: { leadPushed: true } }
      ),
    [setParams]
  );
  const pushed = Boolean(location.state?.leadPushed);
  const closeLead = useCallback(() => {
    if (pushed) {
      navigate(-1);
      return;
    }
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('lead');
        return next;
      },
      { replace: true }
    );
  }, [pushed, navigate, setParams]);

  // The drawer stays mounted for a beat after it closes so it can animate out.
  const [shownId, setShownId] = useState(leadId);
  useEffect(() => {
    if (leadId) {
      setShownId(leadId);
      return undefined;
    }
    const t = setTimeout(() => setShownId(null), 220);
    return () => clearTimeout(t);
  }, [leadId]);

  const value = useMemo(
    () => ({ counts, refreshCounts, subscribe, notify, openLead, closeLead, leadId }),
    [counts, refreshCounts, subscribe, notify, openLead, closeLead, leadId]
  );

  return (
    <LeadsCtx.Provider value={value}>
      {children}
      {shownId ? (
        <Suspense fallback={null}>
          <LeadDrawer leadId={shownId} open={Boolean(leadId)} onClose={closeLead} onChanged={notify} />
        </Suspense>
      ) : null}
    </LeadsCtx.Provider>
  );
}
