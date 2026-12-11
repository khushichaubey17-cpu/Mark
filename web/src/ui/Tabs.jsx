import React, { useRef } from 'react';
import * as T from '@radix-ui/react-tabs';
import { cx } from '../lib/cx.js';
import { Icon } from './Icon.jsx';

/** Underlined tabs for the sections of one record. Arrow keys move between them. */
export function Tabs({ value, onValueChange, tabs, children, className, listClassName }) {
  return (
    <T.Root value={value} onValueChange={onValueChange} className={cx('flex min-h-0 flex-col', className)}>
      <T.List className={cx('no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line px-4', listClassName)}>
        {tabs.map((t) => (
          <T.Trigger
            key={t.value}
            value={t.value}
            className={cx(
              'relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2 text-sm font-medium text-muted outline-none transition-colors duration-150',
              'hover:text-fg data-[state=active]:text-fg',
              'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-accent-fg after:opacity-0 after:transition-opacity after:duration-150',
              'data-[state=active]:after:opacity-100 focus-visible:bg-wash-strong'
            )}
          >
            {t.icon ? <Icon icon={t.icon} /> : null}
            {t.label}
            {t.count != null ? <span className="tabular text-xs text-faint">{t.count}</span> : null}
          </T.Trigger>
        ))}
      </T.List>
      {children}
    </T.Root>
  );
}

export function TabPanel({ value, className, children }) {
  return (
    <T.Content value={value} className={cx('min-h-0 flex-1 outline-none', className)}>
      {children}
    </T.Content>
  );
}

/**
 * A row of mutually exclusive choices - which queue, which status, which mode.
 * Behaves as a radio group: one tab stop, arrows move and select.
 */
export function SegmentedControl({ value, onChange, options, size = 'md', className, label }) {
  const ref = useRef(null);
  const onKeyDown = (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys) && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const live = options.filter((o) => !o.disabled);
    const i = live.findIndex((o) => o.value === value);
    const next =
      e.key === 'Home' ? live[0] : e.key === 'End' ? live[live.length - 1] : live[(i + keys[e.key] + live.length) % live.length];
    if (!next) return;
    onChange?.(next.value);
    requestAnimationFrame(() => ref.current?.querySelector('[aria-checked="true"]')?.focus());
  };

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cx('no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-line bg-panel p-0.5', className)}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={o.disabled}
            title={o.title}
            onClick={() => onChange?.(o.value)}
            className={cx(
              'inline-flex shrink-0 select-none items-center gap-1.5 whitespace-nowrap rounded-sm font-medium transition-colors duration-150 disabled:opacity-45',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-sm',
              on ? 'bg-raised text-fg ring-1 ring-line-strong' : 'text-muted hover:bg-wash hover:text-fg'
            )}
          >
            {o.icon ? <Icon icon={o.icon} className={on ? 'text-accent-fg' : ''} /> : null}
            {o.label}
            {o.count != null ? (
              <span className={cx('tabular text-xs', on ? 'text-muted' : 'text-faint')}>{typeof o.count === 'number' ? o.count.toLocaleString() : o.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
