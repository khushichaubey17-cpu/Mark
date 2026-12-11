import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../api.js';
import { useToast } from '../ui/Toast.jsx';
import { SweepCtx, useLeads } from './context.js';

const FINISHED = ['done', 'failed', 'cancelled'];
export const inFlight = (run) => Boolean(run) && !FINISHED.includes(run.status);

/**
 * Discovery sweeps, held above the pages so a sweep keeps being watched after
 * you leave Discovery: the source pill pulses, and the result toast arrives
 * wherever you are.
 *
 * Polls only while a sweep is actually in flight.
 */
export function SweepProvider({ children }) {
  const toast = useToast();
  const { notify } = useLeads();
  const [runs, setRuns] = useState(null);
  const [liveRun, setLiveRun] = useState(null);

  const loadRuns = useCallback(
    () =>
      api
        .listRuns()
        .then((list) => {
          setRuns(list);
          return list;
        })
        .catch(() => null),
    []
  );

  // A sweep started before this page load (or in another tab) is picked up here.
  useEffect(() => {
    api
      .listRuns(5)
      .then((list) => {
        const running = list.find(inFlight);
        if (running) setLiveRun((cur) => cur || running);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!inFlight(liveRun)) return undefined;
    const id = liveRun.id;
    const t = setInterval(async () => {
      try {
        const r = await api.getRun(id);
        setLiveRun((cur) => (cur && cur.id === id ? r : cur));
        if (FINISHED.includes(r.status)) {
          loadRuns();
          notify();
          if (r.status === 'done') {
            toast.success(r.new_count + ' new leads found. ' + r.dupe_count + ' were already in the system.');
          } else if (r.status === 'failed') {
            toast.error('Sweep failed: ' + r.error);
          }
        }
      } catch {
        /* keep polling */
      }
    }, 1500);
    return () => clearInterval(t);
  }, [liveRun?.id, liveRun?.status, loadRuns, notify, toast]);

  const start = useCallback(
    async (body, categoryCount) => {
      const { run } = await api.startRun(body);
      setLiveRun(run);
      loadRuns();
      toast.success('Sweep started across ' + categoryCount + ' categories.');
      return run;
    },
    [loadRuns, toast]
  );

  const cancel = useCallback(
    async (id) => {
      await api.cancelRun(id);
      loadRuns();
    },
    [loadRuns]
  );

  const value = useMemo(
    () => ({ runs, loadRuns, liveRun, sweeping: inFlight(liveRun), start, cancel }),
    [runs, loadRuns, liveRun, start, cancel]
  );
  return <SweepCtx.Provider value={value}>{children}</SweepCtx.Provider>;
}
