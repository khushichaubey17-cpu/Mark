import React, { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../lib/cx.js';
import { Icon, Spinner } from './Icon.jsx';
import { Tooltip } from './Tooltip.jsx';

const BASE =
  'inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-sm font-medium ' +
  'transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45 ' +
  'aria-disabled:pointer-events-none aria-disabled:opacity-45';

const SIZES = {
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-8 px-3 text-sm',
  lg: 'h-10 px-4 text-base',
};

const SQUARE = { sm: 'size-7', md: 'size-8', lg: 'size-10' };

const VARIANTS = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover',
  secondary: 'border border-line-strong bg-raised text-fg hover:bg-raised-hover',
  ghost: 'text-muted hover:bg-wash-strong hover:text-fg',
  danger: 'border border-bad/40 text-bad-fg hover:bg-bad-soft',
  'danger-solid': 'bg-bad-strong text-white hover:brightness-90',
  accent: 'bg-accent-soft text-accent-fg hover:bg-accent/30',
};

/**
 * The one button. Renders a router link with `to`, a plain link with `href`,
 * and a button otherwise - they look and behave the same.
 */
export const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, loading, disabled, block, className, children, to, href, type, ...rest },
  ref
) {
  const cls = cx(BASE, SIZES[size], VARIANTS[variant], block && 'w-full', className);
  const inner = (
    <>
      {loading ? <Spinner /> : icon ? <Icon icon={icon} /> : null}
      {children}
      {iconRight ? <Icon icon={iconRight} /> : null}
    </>
  );
  const off = disabled || loading;
  if (to != null) {
    return (
      <Link ref={ref} to={to} className={cls} aria-disabled={off || undefined} tabIndex={off ? -1 : undefined} {...rest}>
        {inner}
      </Link>
    );
  }
  if (href != null) {
    return (
      <a ref={ref} href={off ? undefined : href} className={cls} aria-disabled={off || undefined} {...rest}>
        {inner}
      </a>
    );
  }
  return (
    <button ref={ref} type={type || 'button'} className={cls} disabled={off} {...rest}>
      {inner}
    </button>
  );
});

/** A button that is only an icon. The label is its accessible name and its tooltip. */
export const IconButton = forwardRef(function IconButton(
  { icon, label, size = 'md', variant = 'ghost', tooltip = true, tooltipSide, className, href, ...rest },
  ref
) {
  const cls = cx(BASE, SQUARE[size], VARIANTS[variant], className);
  const el = href ? (
    <a ref={ref} href={href} aria-label={label} className={cls} {...rest}>
      <Icon icon={icon} />
    </a>
  ) : (
    <button ref={ref} type="button" aria-label={label} className={cls} {...rest}>
      <Icon icon={icon} />
    </button>
  );
  return tooltip ? (
    <Tooltip content={label} side={tooltipSide}>
      {el}
    </Tooltip>
  ) : (
    el
  );
});
