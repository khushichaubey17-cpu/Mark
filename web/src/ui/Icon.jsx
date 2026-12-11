import React from 'react';
import { cx } from '../lib/cx.js';

/**
 * Every icon in the app goes through here, so there is exactly one size and
 * one stroke weight. Icons are decoration unless given a label.
 */
export function Icon({ icon: Glyph, label, className, ...rest }) {
  return (
    <Glyph
      size={16}
      strokeWidth={1.75}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      className={cx('shrink-0', className)}
      {...rest}
    />
  );
}

/** Indeterminate work. Inherits the text colour of whatever it sits in. */
export function Spinner({ className, label = 'Loading' }) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cx('inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent opacity-70', className)}
    />
  );
}
