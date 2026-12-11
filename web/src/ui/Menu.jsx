import React from 'react';
import * as M from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { Icon } from './Icon.jsx';

const ITEM =
  'flex min-h-8 cursor-pointer select-none items-center gap-2 rounded-xs px-2 py-1 text-sm text-fg outline-none ' +
  'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[highlighted]:bg-wash-strong';

/** A menu of actions hanging off a trigger. Arrow keys, type-ahead and Escape come from Radix. */
export function Menu({ trigger, children, align = 'end', side = 'bottom', className, open, onOpenChange }) {
  return (
    <M.Root open={open} onOpenChange={onOpenChange}>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content
          align={align}
          side={side}
          sideOffset={4}
          collisionPadding={8}
          className={cx(
            'z-[60] min-w-48 max-w-80 rounded-md bg-overlay p-1 shadow-popover outline-none',
            'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
            className
          )}
        >
          {children}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

export function MenuItem({ icon, tone, hint, className, children, ...rest }) {
  return (
    <M.Item className={cx(ITEM, tone === 'bad' && 'text-bad-fg', className)} {...rest}>
      {icon ? <Icon icon={icon} className={tone === 'bad' ? '' : 'text-muted'} /> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {hint ? <span className="block text-xs leading-snug text-muted">{hint}</span> : null}
      </span>
    </M.Item>
  );
}

/** One of a set: shows a tick on the current choice. */
export function MenuRadio({ value, current, onSelect, hint, children, ...rest }) {
  const on = String(value) === String(current ?? '');
  return (
    <M.Item className={ITEM} onSelect={() => onSelect?.(value)} role="menuitemradio" aria-checked={on} {...rest}>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {hint ? <span className="block text-xs leading-snug text-muted">{hint}</span> : null}
      </span>
      {on ? <Icon icon={Check} className="text-accent-fg" /> : <span className="size-4 shrink-0" />}
    </M.Item>
  );
}

export function MenuLabel({ children }) {
  return <M.Label className="px-2 pb-1 pt-1.5 text-2xs font-medium uppercase tracking-wider text-muted">{children}</M.Label>;
}

export function MenuSeparator() {
  return <M.Separator className="-mx-1 my-1 h-px bg-line" />;
}
