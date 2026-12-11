import { useCallback, useEffect, useRef, useState } from 'react';

/** A ref that always holds the latest value, for handlers that must not go stale. */
export function useLatest(value) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** True when the person has asked the system for less motion. */
export function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** State mirrored into localStorage. A blocked or full storage just means it is not remembered. */
export function useStoredState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? initial : JSON.parse(raw);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next) => {
      setValue((prev) => {
        const v = typeof next === 'function' ? next(prev) : next;
        try {
          localStorage.setItem(key, JSON.stringify(v));
        } catch {
          /* not remembered, still works */
        }
        return v;
      });
    },
    [key]
  );
  return [value, set];
}

const isTyping = (el) =>
  el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

/**
 * Global keyboard shortcuts.
 *
 * `bindings` maps a key ("k", "?", "Escape") or a two-key sequence ("g b") to a
 * handler. A binding prefixed "mod+" needs Ctrl or Cmd and fires even while
 * typing; plain keys never fire inside a field, so they cannot eat a letter.
 * A handler may return false to decline the key and leave it to the browser.
 */
export function useHotkeys(bindings, { enabled = true } = {}) {
  const latest = useLatest(bindings);
  useEffect(() => {
    if (!enabled) return undefined;
    let pending = null;
    let timer = null;
    const onKey = (e) => {
      if (e.defaultPrevented || e.isComposing) return;
      const map = latest.current;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const mod = e.metaKey || e.ctrlKey;
      if (mod) {
        const fn = map['mod+' + key];
        if (fn && fn(e) !== false) e.preventDefault();
        return;
      }
      if (e.altKey || isTyping(e.target)) return;
      // Anything open on top of the page owns the keyboard.
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      if (pending) {
        const fn = map[pending + ' ' + key];
        pending = null;
        clearTimeout(timer);
        if (fn) {
          if (fn(e) !== false) e.preventDefault();
          return;
        }
      }
      if (Object.keys(map).some((k) => k.startsWith(key + ' '))) {
        pending = key;
        clearTimeout(timer);
        timer = setTimeout(() => { pending = null; }, 900);
        return;
      }
      const fn = map[key];
      // A handler that returns false declined the key, and the browser keeps it.
      if (fn && fn(e) !== false) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(timer);
    };
  }, [enabled, latest]);
}

/**
 * Count a number up from zero once, the first time it arrives. Later changes
 * land at once: a figure that re-animates on every refresh reads as a slot
 * machine, not a dashboard.
 */
export function useCountUp(target, { duration = 650 } = {}) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(null);
  const done = useRef(false);
  useEffect(() => {
    if (target == null || !Number.isFinite(Number(target))) return undefined;
    const end = Number(target);
    if (done.current || reduced || end === 0) {
      done.current = true;
      setShown(end);
      return undefined;
    }
    done.current = true;
    const start = performance.now();
    let raf = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(end * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // If the effect is torn down mid-count, the next run lands on the final value.
    return () => cancelAnimationFrame(raf);
  }, [target, reduced, duration]);
  return shown;
}

/** Runs `fn` every `ms` while `active`, and never while the tab is hidden. */
export function useInterval(fn, ms, active = true) {
  const latest = useLatest(fn);
  useEffect(() => {
    if (!active || !ms) return undefined;
    const t = setInterval(() => {
      if (!document.hidden) latest.current();
    }, ms);
    return () => clearInterval(t);
  }, [ms, active, latest]);
}

/** Copy text, and say whether it worked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The modifier key as this machine names it. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘' : 'Ctrl';
