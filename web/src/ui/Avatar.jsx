import React from 'react';
import { cx } from '../lib/cx.js';
import { initials } from '../lib/format.js';
import { Tooltip } from './Tooltip.jsx';

const SIZE = { sm: 'size-5 text-[9px]', md: 'size-6 text-[10px]', lg: 'size-8 text-xs' };

// A person always gets the same tint. Six quiet mixes of the chart hues into the surface.
const TINTS = [
  'bg-[color-mix(in_oklab,var(--viz-1)_26%,var(--raised))]',
  'bg-[color-mix(in_oklab,var(--viz-7)_28%,var(--raised))]',
  'bg-[color-mix(in_oklab,var(--viz-3)_26%,var(--raised))]',
  'bg-[color-mix(in_oklab,var(--viz-5)_26%,var(--raised))]',
  'bg-[color-mix(in_oklab,var(--viz-4)_26%,var(--raised))]',
  'bg-[color-mix(in_oklab,var(--viz-2)_24%,var(--raised))]',
];

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** A person, as their initials. Pass `title` to name them on hover. */
export function Avatar({ name, size = 'md', className, title }) {
  const label = String(name || '').trim();
  const el = (
    <span
      aria-hidden={title === false ? true : undefined}
      aria-label={title === false ? undefined : label || 'Unassigned'}
      role={title === false ? undefined : 'img'}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-tight text-fg ring-1 ring-line',
        SIZE[size],
        label ? TINTS[hash(label) % TINTS.length] : 'border border-dashed border-line-strong bg-transparent text-faint ring-0',
        className
      )}
    >
      {label ? initials(label) : ''}
    </span>
  );
  return title === false || !label ? el : <Tooltip content={title || label}>{el}</Tooltip>;
}
