import { createContext, useContext, useEffect } from 'react';
import { useLatest } from '../lib/hooks.js';

/** Everything from /meta/bootstrap, plus `reload`. */
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

/** Theme preference and the theme actually showing. */
export const ThemeCtx = createContext(null);
export const useTheme = () => useContext(ThemeCtx);

/**
 * What the whole app knows about leads: the live queue counts, how to open a
 * lead from anywhere, and a way to say "leads changed" so every list on screen
 * reloads.
 */
export const LeadsCtx = createContext(null);
export const useLeads = () => useContext(LeadsCtx);

/** Run `fn` whenever any part of the app reports that leads changed. */
export function useLeadsChanged(fn) {
  const { subscribe } = useLeads();
  const latest = useLatest(fn);
  useEffect(() => subscribe(() => latest.current()), [subscribe, latest]);
}

/** The sweep in flight (if any), its history, and how to start or cancel one. */
export const SweepCtx = createContext(null);
export const useSweeps = () => useContext(SweepCtx);

/** Shell controls: sidebar, command palette, shortcut sheet, and the page's scroll element. */
export const ShellCtx = createContext(null);
export const useShell = () => useContext(ShellCtx);
