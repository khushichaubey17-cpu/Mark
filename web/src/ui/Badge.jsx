import React, { forwardRef } from 'react';
import { cx } from '../lib/cx.js';
import { Icon } from './Icon.jsx';

/**
 * A short label with a meaning. `tone` picks the meaning (good, warn, bad,
 * info, accent, neutral, or a band: hot, warm, cold, won, lost); the colour
 * follows from the tokens, so "hot" is the same green on every screen.
 *
 * With an icon the badge is a little taller, so the icon keeps its one size.
 */
export const Badge = forwardRef(function Badge(
  { tone = 'neutral', variant = 'soft', icon, dot, className, children, ...rest },
  ref
) {
  return (
    <span
      ref={ref}
      data-tone={tone}
      className={cx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full text-2xs font-medium',
        icon ? 'h-6 pl-1.5 pr-2' : 'h-5 px-2',
        variant === 'soft' && 'bg-tone-soft text-tone-fg',
        variant === 'outline' && 'border border-line-strong text-muted',
        className
      )}
      {...rest}
    >
      {dot ? <span className="size-1.5 rounded-full bg-tone" aria-hidden="true" /> : null}
      {icon ? <Icon icon={icon} /> : null}
      {children}
    </span>
  );
});

/** A key on the keyboard. */
export function Kbd({ children, className, inverse }) {
  return (
    <kbd
      className={cx(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-xs border px-1 font-mono text-2xs font-medium',
        // On a filled button the key takes the button's own ink.
        inverse ? 'border-white/35 bg-white/15 text-white' : 'border-line-strong bg-wash text-muted',
        className
      )}
    >
      {children}
    </kbd>
  );
}

/**
 * A filter chip: a toggle with an optional count of what picking it returns.
 * `count="pending"` holds a count-sized space while the number is on its way,
 * so a row of chips does not change width (and wrap) when the counts land.
 */
export const Chip = forwardRef(function Chip({ selected, count, icon, className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={Boolean(selected)}
      className={cx(
        'inline-flex h-7 shrink-0 select-none items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium transition-colors duration-150',
        selected
          ? 'border-accent/50 bg-accent-soft text-accent-fg'
          : 'border-line-strong text-muted hover:bg-wash-strong hover:text-fg',
        className
      )}
      {...rest}
    >
      {icon ? <Icon icon={icon} /> : null}
      {children}
      {count === 'pending' ? (
        <span className="inline-block h-2.5 w-5 animate-skeleton rounded-xs bg-wash-strong" aria-hidden="true" />
      ) : count != null ? (
        <span className={cx('tabular', selected ? 'text-accent-fg' : 'text-faint')}>{Number(count).toLocaleString()}</span>
      ) : null}
    </button>
  );
});
