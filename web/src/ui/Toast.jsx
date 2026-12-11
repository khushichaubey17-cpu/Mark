import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { Icon } from './Icon.jsx';

const ToastCtx = createContext(null);

/** `toast.info(msg)`, `toast.success(msg)`, `toast.error(msgOrError)`. */
export const useToast = () => useContext(ToastCtx);

const KIND = {
  info: { icon: Info, tone: 'info', role: 'status' },
  success: { icon: CircleCheck, tone: 'good', role: 'status' },
  error: { icon: CircleAlert, tone: 'bad', role: 'alert' },
};

/**
 * Short messages about something that just happened. Info and success leave
 * after 4.5 seconds, errors after 7; hovering one holds it, and each can be
 * dismissed by hand. The object handed to callers never changes identity, so
 * it is safe in a dependency list.
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const arm = useCallback(
    (id, ms) => {
      clearTimeout(timers.current.get(id));
      timers.current.set(id, setTimeout(() => dismiss(id), ms));
    },
    [dismiss]
  );

  const push = useCallback(
    (message, kind = 'info', ms = 4500) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((t) => [...t.slice(-4), { id, message: String(message ?? ''), kind, ms }]);
      arm(id, ms);
    },
    [arm]
  );

  const api = useMemo(
    () => ({
      info: (m) => push(m, 'info'),
      success: (m) => push(m, 'success'),
      error: (m) => push(typeof m === 'string' ? m : m?.message || 'Something went wrong', 'error', 7000),
    }),
    [push]
  );

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div data-toast-region className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[min(400px,calc(100vw-32px))] flex-col gap-2">
        {toasts.map((t) => {
          const k = KIND[t.kind] || KIND.info;
          return (
            <div
              key={t.id}
              role={k.role}
              data-tone={k.tone}
              onMouseEnter={() => clearTimeout(timers.current.get(t.id))}
              onMouseLeave={() => arm(t.id, 2500)}
              className="pointer-events-auto flex animate-toast-in items-start gap-2.5 rounded-md bg-overlay py-2.5 pl-3 pr-2 text-sm text-fg shadow-popover"
            >
              <Icon icon={k.icon} className="mt-0.5 text-tone-fg" />
              <p className="min-w-0 flex-1 whitespace-pre-line break-words leading-5">{t.message}</p>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => dismiss(t.id)}
                className={cx('flex size-6 shrink-0 items-center justify-center rounded-xs text-faint hover:bg-wash-strong hover:text-fg')}
              >
                <Icon icon={X} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}
