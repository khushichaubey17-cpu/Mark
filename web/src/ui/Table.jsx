import React from 'react';
import { cx } from '../lib/cx.js';
import { Tooltip } from './Tooltip.jsx';

/**
 * A plain data table: hairline rows, small-caps headers, numbers right-aligned
 * and tabular so columns line up. Scrolls sideways on its own rather than
 * pushing the page wide.
 */
export function Table({ className, children, maxHeight, label }) {
  return (
    <div className={cx('overflow-auto rounded-md border border-line', maxHeight, className)}>
      <table aria-label={label} className="w-full border-collapse text-sm">
        {children}
      </table>
    </div>
  );
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' };

/** A column header. `tip` explains the column on hover and on keyboard focus. */
export function Th({ align = 'left', tip, className, children, ...rest }) {
  const cls = cx(
    'sticky top-0 z-[1] h-9 whitespace-nowrap border-b border-line bg-panel px-3 text-2xs font-medium uppercase tracking-wider text-faint',
    ALIGN[align],
    className
  );
  if (!tip) {
    return (
      <th scope="col" className={cls} {...rest}>
        {children}
      </th>
    );
  }
  return (
    <th scope="col" className={cls} {...rest}>
      <Tooltip content={tip}>
        <span tabIndex={0} className="cursor-help underline decoration-line-strong decoration-dotted underline-offset-4">
          {children}
        </span>
      </Tooltip>
    </th>
  );
}

export function Td({ align = 'left', numeric, className, children, ...rest }) {
  return (
    <td
      className={cx('border-b border-line px-3 py-2 align-middle', ALIGN[numeric ? 'right' : align], numeric && 'tabular', className)}
      {...rest}
    >
      {children}
    </td>
  );
}

export function Tr({ selected, onClick, className, children, ...rest }) {
  return (
    <tr
      onClick={onClick}
      className={cx(
        'transition-colors duration-150 last:[&>td]:border-b-0',
        onClick && 'cursor-pointer',
        selected ? 'bg-accent-soft' : 'hover:bg-wash',
        className
      )}
      {...rest}
    >
      {children}
    </tr>
  );
}

/** One row that fills the table, for "nothing here yet". */
export function TableEmpty({ colSpan, children }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-6 text-center text-sm text-muted">
        {children}
      </td>
    </tr>
  );
}
