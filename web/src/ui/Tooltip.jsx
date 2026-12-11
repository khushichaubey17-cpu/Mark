import React from 'react';
import * as T from '@radix-ui/react-tooltip';
import { cx } from '../lib/cx.js';

export function TooltipProvider({ children }) {
  return (
    <T.Provider delayDuration={300} skipDelayDuration={200}>
      {children}
    </T.Provider>
  );
}

/**
 * An explanation on hover or keyboard focus. It adds to what is on screen and
 * never replaces it: anything a person needs in order to act is also visible
 * without it.
 *
 * `content` may hold newlines; each becomes its own line.
 */
export function Tooltip({ content, side = 'top', align = 'center', children, className }) {
  if (!content) return children;
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={10}
          className={cx(
            'z-[70] max-w-80 rounded-sm bg-tooltip-bg px-2 py-1.5 text-xs leading-snug text-tooltip-fg whitespace-pre-line shadow-popover',
            'data-[state=delayed-open]:animate-fade-in data-[state=instant-open]:animate-fade-in data-[state=closed]:animate-fade-out',
            className
          )}
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

/**
 * Text that carries an explanation. Focusable, so the explanation is reachable
 * from the keyboard, and marked with a dotted underline so it is discoverable.
 */
export function Explain({ tip, children, className, underline = true }) {
  if (!tip) return <span className={className}>{children}</span>;
  return (
    <Tooltip content={tip}>
      <span
        tabIndex={0}
        className={cx(underline && 'underline decoration-line-strong decoration-dotted underline-offset-4', 'cursor-help', className)}
      >
        {children}
      </span>
    </Tooltip>
  );
}

/**
 * A small card on hover or keyboard focus, for a breakdown rather than a
 * sentence. The trigger must be focusable, and whatever the card shows must
 * also live somewhere a click can reach.
 */
export function HoverCard({ content, side = 'bottom', align = 'start', children, className }) {
  if (!content) return children;
  return (
    <T.Root delayDuration={120}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={12}
          className={cx(
            'z-[70] w-80 max-w-[calc(100vw-24px)] rounded-lg bg-overlay p-3.5 text-sm text-fg shadow-popover',
            'data-[state=delayed-open]:animate-pop-in data-[state=instant-open]:animate-pop-in data-[state=closed]:animate-fade-out',
            className
          )}
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
