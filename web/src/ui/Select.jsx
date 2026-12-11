import React, { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { Icon } from './Icon.jsx';

const TRIGGER =
  'inline-flex min-w-0 items-center justify-between gap-2 rounded-sm border border-line-strong bg-raised text-left text-fg ' +
  'outline-none transition-colors duration-150 hover:bg-raised-hover focus-visible:border-accent-fg focus-visible:ring-2 ' +
  'focus-visible:ring-accent-soft disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-accent-fg';

const HEIGHT = { sm: 'h-7 px-2 text-xs', md: 'h-8 px-2.5 text-sm', lg: 'h-10 px-3 text-base' };

// cmdk matches on the item value; an empty string is not a usable one, so every value is wrapped.
const wrap = (v) => 'v:' + String(v);

const matches = (_value, search, keywords) => ((keywords || []).join(' ').toLowerCase().includes(search.toLowerCase()) ? 1 : 0);

/**
 * A dropdown that picks one of `options` ({ value, label, hint, count, disabled }).
 *
 * Lists longer than a handful get a search box; shorter ones still filter as
 * you type. Arrow keys move, Enter picks, Escape closes.
 */
export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select',
  size = 'md',
  className,
  disabled,
  searchable,
  align = 'start',
  title,
  'aria-label': ariaLabel,
  ...rest
}) {
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => options.find((o) => String(o.value) === String(value ?? '')), [options, value]);
  const showSearch = searchable ?? options.length > 8;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          title={title}
          disabled={disabled}
          // Full width unless the caller gives a width of its own - two width classes on one element would race.
          className={cx(TRIGGER, HEIGHT[size], /(^|\s)w-/.test(className || '') ? null : 'w-full', className)}
          {...rest}
        >
          <span className={cx('min-w-0 flex-1 truncate', !selected && 'text-faint')}>{selected ? selected.label : placeholder}</span>
          <Icon icon={ChevronsUpDown} className="text-faint" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          className="z-[60] w-max min-w-(--radix-popover-trigger-width) max-w-96 rounded-md bg-overlay p-1 shadow-popover outline-none data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out"
        >
          <Command loop filter={matches} defaultValue={selected ? wrap(selected.value) : undefined}>
            <Command.Input
              autoFocus
              aria-label={ariaLabel ? 'Search ' + ariaLabel : 'Search options'}
              placeholder="Search"
              className={cx(
                showSearch
                  ? 'mb-1 h-8 w-full rounded-xs bg-wash px-2 text-sm text-fg outline-none placeholder:text-faint'
                  : 'sr-only'
              )}
            />
            <Command.List className="max-h-72 overflow-y-auto outline-none">
              <Command.Empty className="px-2 py-3 text-xs text-faint">Nothing matches.</Command.Empty>
              {options.map((o) => (
                <Command.Item
                  key={String(o.value)}
                  value={wrap(o.value)}
                  keywords={[String(o.label), o.hint ? String(o.hint) : '']}
                  disabled={o.disabled}
                  onSelect={() => {
                    onChange?.(o.value);
                    setOpen(false);
                  }}
                  className="flex min-h-8 cursor-pointer items-center gap-2 rounded-xs px-2 py-1 text-sm text-fg outline-none data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-45 data-[selected=true]:bg-wash-strong"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{o.label}</span>
                    {o.hint ? <span className="block truncate text-xs text-muted">{o.hint}</span> : null}
                  </span>
                  {o.count != null ? <span className="tabular text-xs text-muted">{Number(o.count).toLocaleString()}</span> : null}
                  {String(o.value) === String(value ?? '') ? <Icon icon={Check} className="text-accent-fg" /> : <span className="size-4 shrink-0" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
