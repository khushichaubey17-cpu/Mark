import React from 'react';
import * as D from '@radix-ui/react-dialog';
import { AnimatePresence, LazyMotion, domAnimation, m } from 'motion/react';
import { cx } from '../lib/cx.js';
import { keepOpenForToasts } from './Dialog.jsx';

const SPRING = { type: 'spring', stiffness: 520, damping: 42, mass: 0.85 };

/**
 * A panel that slides in from the right edge and keeps the page behind it in
 * view. Same focus and dismissal rules as a dialog. It settles on a spring and
 * leaves faster than it arrives.
 *
 * Lives in its own file so the animation library only loads with the screens
 * that open a sheet.
 */
export function Sheet({ open, onOpenChange, label, children, width = 'w-[min(820px,100vw)]', className }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <LazyMotion features={domAnimation} strict>
        <AnimatePresence>
          {open ? (
            <D.Portal forceMount>
              <D.Overlay asChild forceMount>
                <m.div
                  className="fixed inset-0 z-50 bg-scrim"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                />
              </D.Overlay>
              <D.Content asChild forceMount onPointerDownOutside={keepOpenForToasts}>
                <m.div
                  className={cx('fixed inset-y-0 right-0 z-50 flex flex-col border-l border-line bg-bg shadow-overlay outline-none', width, className)}
                  initial={{ x: 48, opacity: 0 }}
                  animate={{ x: 0, opacity: 1, transition: SPRING }}
                  exit={{ x: 32, opacity: 0, transition: { duration: 0.12, ease: 'easeIn' } }}
                >
                  <D.Title className="sr-only">{label}</D.Title>
                  <D.Description className="sr-only">{label}</D.Description>
                  {children}
                </m.div>
              </D.Content>
            </D.Portal>
          ) : null}
        </AnimatePresence>
      </LazyMotion>
    </D.Root>
  );
}

export const SheetClose = D.Close;
