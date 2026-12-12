import React from 'react';
import * as D from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { IconButton } from './Button.jsx';

const WIDTH = {
  sm: 'max-w-[440px]',
  md: 'max-w-[560px]',
  lg: 'max-w-[880px]',
  xl: 'max-w-[1120px]',
};

/** Dismissing a toast must not count as "clicked outside the dialog". */
export function keepOpenForToasts(e) {
  if (e.target instanceof Element && e.target.closest('[data-toast-region]')) e.preventDefault();
}

/**
 * A modal dialog. Focus is trapped inside, Escape and a click outside close
 * it, and focus returns to whatever opened it.
 */
export function Dialog({ open, onOpenChange, title, description, children, footer, size = 'md', className, onOpenAutoFocus }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <D.Content
          onOpenAutoFocus={onOpenAutoFocus}
          onPointerDownOutside={keepOpenForToasts}
          className={cx(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-48px)] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-xl bg-overlay shadow-overlay outline-none',
            'data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in',
            WIDTH[size],
            className
          )}
        >
          <header className="flex shrink-0 items-start gap-3 px-5 pb-3 pt-4">
            <div className="min-w-0 flex-1">
              <D.Title className="text-md font-semibold tracking-tight text-fg">{title}</D.Title>
              {description ? (
                <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</D.Description>
              )}
            </div>
            <D.Close asChild>
              <IconButton icon={X} label="Close" size="sm" tooltip={false} />
            </D.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          {footer ? <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer> : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export const DialogClose = D.Close;
