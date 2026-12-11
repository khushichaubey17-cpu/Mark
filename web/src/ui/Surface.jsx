import React, { useState } from 'react';
import { Check, CircleAlert, CircleCheck, Copy, Info, TriangleAlert } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { copyText } from '../lib/hooks.js';
import { Icon } from './Icon.jsx';
import { Button } from './Button.jsx';
import { Tooltip } from './Tooltip.jsx';

/**
 * The explanation behind a heading, as an (i) beside it: on hover and on
 * keyboard focus, out of the way otherwise. Screens stay figures and titles;
 * the "why" is one hover away.
 */
export function InfoTip({ content, label = 'About this' }) {
  if (!content) return null;
  return (
    <Tooltip content={content}>
      <button
        type="button"
        aria-label={label}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-faint transition-colors duration-150 hover:text-fg"
      >
        <Info size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

/** A bordered surface one step above the canvas. */
export function Card({ as: Tag = 'section', className, children, ...rest }) {
  return (
    <Tag className={cx('rounded-lg border border-line bg-panel', className)} {...rest}>
      {children}
    </Tag>
  );
}

/** The top of a card: what it is, an optional line about it, and its actions on the right. */
export function CardHeader({ title, description, actions, icon, className, as: Heading = 'h2' }) {
  return (
    <header className={cx('flex items-start gap-3 px-4 pt-4', className)}>
      {icon ? (
        <span className="mt-0.5 text-muted">
          <Icon icon={icon} />
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <Heading className="truncate text-base font-semibold tracking-tight text-fg">{title}</Heading>
          <InfoTip content={description} label={typeof title === 'string' ? 'About ' + title : undefined} />
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div> : null}
    </header>
  );
}

export function CardBody({ className, children }) {
  return <div className={cx('p-4', className)}>{children}</div>;
}

/** The small capitals over a group of things. */
export function Overline({ className, children, as: Tag = 'div' }) {
  return <Tag className={cx('text-2xs font-medium uppercase tracking-wider text-faint', className)}>{children}</Tag>;
}

const CALLOUT_ICON = { info: Info, good: CircleCheck, warn: TriangleAlert, bad: CircleAlert, accent: Info, neutral: Info };

/**
 * A note that explains a rule or a state. The tone carries the meaning and the
 * icon repeats it, so it does not depend on colour alone.
 */
export function Callout({ tone = 'warn', title, icon, className, children, actions }) {
  return (
    <div
      data-tone={tone}
      role={tone === 'bad' ? 'alert' : 'note'}
      className={cx('flex gap-2.5 rounded-md border border-tone/25 bg-tone-soft px-3 py-2.5 text-sm leading-5 text-fg', className)}
    >
      <Icon icon={icon || CALLOUT_ICON[tone] || Info} className="mt-0.5 text-tone-fg" />
      <div className="min-w-0 flex-1">
        {title ? <strong className="font-semibold">{title} </strong> : null}
        {children}
        {actions ? <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

/** What to show when there is nothing to show: what this place is for, and the next step. */
// h2 by default: it most often sits straight under a page title, and h1 -> h3 skips a level.
export function EmptyState({ icon, title, children, action, className, compact, heading: Heading = 'h2' }) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-16', className)}>
      {icon ? (
        <span className="mb-3 flex size-10 items-center justify-center rounded-lg border border-line bg-raised text-muted">
          <Icon icon={icon} />
        </span>
      ) : null}
      <Heading className="text-base font-semibold tracking-tight text-fg">{title}</Heading>
      {children ? <p className="mt-1.5 max-w-[52ch] text-sm leading-relaxed text-muted">{children}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  );
}

/** A placeholder the size of what is coming, so nothing jumps when it arrives. */
export function Skeleton({ className }) {
  return <div aria-hidden="true" className={cx('animate-skeleton rounded-sm bg-wash-strong', className)} />;
}

/** A hairline between things that belong together. */
export function Divider({ className }) {
  return <div role="separator" className={cx('h-px bg-line', className)} />;
}

/** A definition list laid out as label / value rows. */
export function KV({ className, children, wide }) {
  return (
    <dl className={cx('grid gap-x-4 gap-y-2 text-sm', wide ? 'grid-cols-[180px_minmax(0,1fr)]' : 'grid-cols-[132px_minmax(0,1fr)]', className)}>
      {children}
    </dl>
  );
}

export function KVRow({ label, children }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-fg">{children}</dd>
    </>
  );
}

/** Copies text and says so in place, for a moment. */
export function CopyButton({ text, label = 'Copy', copiedLabel = 'Copied', size = 'sm', variant = 'ghost', onCopied, disabled, className }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size={size}
      variant={variant}
      icon={done ? Check : Copy}
      disabled={disabled || !text}
      className={className}
      onClick={async () => {
        if (!(await copyText(text))) return;
        setDone(true);
        onCopied?.();
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? copiedLabel : label}
    </Button>
  );
}

/** Determinate progress, 0-100. */
export function Progress({ value, className, label }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
      className={cx('h-1.5 overflow-hidden rounded-full bg-accent-soft', className)}
    >
      <div className="h-full origin-left rounded-full bg-accent transition-transform duration-300 ease-out scale-x-(--p)" style={{ '--p': pct / 100 }} />
    </div>
  );
}

/** The steps of a short flow, with where you are. */
export function Stepper({ steps, current, onStep, className }) {
  return (
    <ol className={cx('flex items-center gap-2', className)}>
      {steps.map((s, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={s.label} className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onStep?.(i)}
              aria-current={state === 'current' ? 'step' : undefined}
              className={cx(
                'flex min-w-0 items-center gap-2 rounded-sm py-1 pl-1 pr-2 text-sm font-medium transition-colors duration-150 hover:bg-wash-strong',
                state === 'todo' ? 'text-muted' : 'text-fg'
              )}
            >
              <span
                className={cx(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-xs tabular',
                  state === 'done' && 'bg-good-soft text-good-fg',
                  state === 'current' && 'bg-accent text-on-accent',
                  state === 'todo' && 'border border-line-strong text-muted'
                )}
              >
                {state === 'done' ? <Icon icon={Check} /> : i + 1}
              </span>
              <span className="truncate">{s.label}</span>
              {s.note ? <span className="hidden truncate font-normal text-faint xl:inline">{s.note}</span> : null}
            </button>
            {i < steps.length - 1 ? <span className="h-px w-6 shrink-0 bg-line-strong" aria-hidden="true" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** The title block at the top of a page. */
export function PageHeader({ title, description, actions, eyebrow, className, children }) {
  return (
    <header className={cx('flex flex-wrap items-start gap-x-6 gap-y-3', className)}>
      <div className="min-w-0 flex-1 basis-80">
        {eyebrow ? <Overline className="mb-1">{eyebrow}</Overline> : null}
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
          <InfoTip content={description} label={typeof title === 'string' ? 'About ' + title : undefined} />
        </div>
        {children}
      </div>
      {actions ? <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div> : null}
    </header>
  );
}

/** The padded, width-capped column most pages live in. */
export function Page({ className, children, wide }) {
  return <div className={cx('mx-auto w-full px-6 pb-16 pt-6', wide ? 'max-w-[1720px]' : 'max-w-[1400px]', className)}>{children}</div>;
}
