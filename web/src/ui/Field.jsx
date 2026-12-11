import React, { forwardRef, useId } from 'react';
import { Search, X } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { Icon } from './Icon.jsx';

const CONTROL =
  'w-full rounded-sm border border-line-strong bg-raised text-fg outline-none transition-colors duration-150 ' +
  'placeholder:text-faint hover:border-faint/60 focus:border-accent-fg focus:ring-2 focus:ring-accent-soft ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

const HEIGHT = { sm: 'h-7 px-2 text-xs', md: 'h-8 px-2.5 text-sm', lg: 'h-10 px-3 text-base' };

export const Input = forwardRef(function Input({ size = 'md', className, numeric, ...rest }, ref) {
  return <input ref={ref} className={cx(CONTROL, HEIGHT[size], numeric && 'tabular', className)} {...rest} />;
});

export const Textarea = forwardRef(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(CONTROL, 'min-h-20 resize-y px-2.5 py-2 text-sm leading-relaxed', className)} {...rest} />;
});

/** A search field: a leading glass, a clear button once there is text, and room for a key hint. */
export const SearchInput = forwardRef(function SearchInput(
  { value, onChange, onClear, placeholder = 'Search', size = 'md', className, hint, ...rest },
  ref
) {
  return (
    <div className={cx('relative', className)}>
      <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-faint">
        <Icon icon={Search} />
      </span>
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={cx(CONTROL, HEIGHT[size], 'pl-8', (value || hint) && 'pr-8')}
        {...rest}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={onClear}
          className="absolute inset-y-0 right-1 my-auto flex size-6 items-center justify-center rounded-xs text-faint hover:bg-wash-strong hover:text-fg"
        >
          <Icon icon={X} />
        </button>
      ) : hint ? (
        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center">{hint}</span>
      ) : null}
    </div>
  );
});

/**
 * A labelled control. The label wraps the control, so clicking the words
 * focuses the field with no id plumbing. `aside` sits beside the label - a
 * link to look the value up, say - and stays outside it so it remains a link.
 */
export function Field({ label, hint, aside, className, children, required }) {
  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className="flex items-baseline gap-1.5 text-xs font-medium text-muted">
          {label}
          {required ? <span className="font-normal text-faint">required</span> : null}
        </span>
        {aside ? null : children}
      </label>
      {aside ? (
        <>
          <div className="-mt-1 text-xs text-faint">{aside}</div>
          {children}
        </>
      ) : null}
      {hint ? <p className="text-xs leading-snug text-faint">{hint}</p> : null}
    </div>
  );
}

/** A checkbox with its label. The native input is kept for the keyboard and screen readers; the box is drawn over it. */
export const Checkbox = forwardRef(function Checkbox({ checked, onChange, label, description, className, disabled, ...rest }, ref) {
  const id = useId();
  return (
    <span className={cx('inline-flex items-start gap-2', disabled && 'opacity-50', className)}>
      <span className="relative mt-0.5 inline-flex size-4 shrink-0">
        <input
          ref={ref}
          id={id}
          type="checkbox"
          checked={Boolean(checked)}
          onChange={onChange}
          disabled={disabled}
          className="peer absolute inset-0 size-4 cursor-pointer appearance-none rounded-xs border border-line-strong bg-raised outline-none transition-colors duration-150 checked:border-accent checked:bg-accent hover:border-faint focus-visible:ring-2 focus-visible:ring-accent-fg disabled:cursor-not-allowed"
          {...rest}
        />
        <span className="pointer-events-none absolute inset-0 hidden items-center justify-center text-on-accent peer-checked:flex">
          <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.5 6.3 4.9 8.6l4.6-5.2" />
          </svg>
        </span>
      </span>
      {label ? (
        <label htmlFor={id} className="min-w-0 text-sm leading-5 text-fg">
          {label}
          {description ? <span className="block text-xs text-faint">{description}</span> : null}
        </label>
      ) : null}
    </span>
  );
});

/** An on/off switch, for settings that take effect at once. */
export function Switch({ checked, onChange, label, disabled, className }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cx(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:opacity-50',
        checked ? 'border-accent bg-accent' : 'border-line-strong bg-wash-strong',
        className
      )}
    >
      <span
        className={cx(
          'size-3.5 rounded-full transition-transform duration-150 ease-out',
          checked ? 'translate-x-[18px] bg-on-accent' : 'translate-x-0.5 bg-muted'
        )}
      />
    </button>
  );
}
