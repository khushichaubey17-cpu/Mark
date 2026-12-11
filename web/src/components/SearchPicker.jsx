import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

const EMPTY = [];
const keyFor = (text) => text.trim().toLocaleLowerCase();

// Values remain plain strings so existing saved ICPs and monitors need no migration.
export default function SearchPicker({
  label,
  value,
  onChange,
  options = EMPTY,
  loadOptions,
  placeholder,
  hint,
  attribution,
  limit = 12,
}) {
  const id = useId(),
    input = useRef(null);
  const [query, setQuery] = useState(''),
    [open, setOpen] = useState(false);
  const [remote, setRemote] = useState(EMPTY),
    [loading, setLoading] = useState(false);
  const [error, setError] = useState(''),
    [active, setActive] = useState(0);
  const full = value.length >= limit;

  useEffect(() => {
    if (!open || !loadOptions || full) return;
    const controller = new AbortController();
    setRemote(EMPTY);
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const result = await loadOptions(query, controller.signal);
        if (!controller.signal.aborted) setRemote(result);
      } catch (e) {
        if (!controller.signal.aborted)
          setError('Suggestions unavailable. Add your own entry or try again.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, loadOptions, full]);

  const entries = useMemo(() => {
    const selected = new Set(value.map(keyFor));
    const source = loadOptions ? remote : options;
    const q = keyFor(query);
    const matches = source.filter(
      (o) =>
        !selected.has(keyFor(o.value)) &&
        (loadOptions ||
          !q ||
          `${o.label} ${o.group || ''}`.toLocaleLowerCase().includes(q)),
    );
    const result = loadOptions ? matches.slice(0, 12) : matches;
    if (
      q &&
      !selected.has(q) &&
      !source.some((o) => keyFor(o.value) === q || keyFor(o.label) === q)
    ) {
      result.push({
        value: query.trim(),
        label: query.trim(),
        group: 'Custom entry',
        custom: true,
      });
    }
    return result;
  }, [value, query, loadOptions, options, remote]);

  useEffect(() => {
    setActive(0);
  }, [query, remote, options, value]);
  useEffect(() => {
    if (open)
      document
        .getElementById(`${id}-option-${active}`)
        ?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open, id]);

  const add = (entry) => {
    if (!entry || full || value.some((v) => keyFor(v) === keyFor(entry.value)))
      return;
    onChange([...value, entry.value]);
    setQuery('');
    setActive(0);
    input.current?.focus();
  };
  return (
    <div
      className="ws-field ws-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="ws-picker-control">
        {value.length > 0 && (
          <ul
            className="ws-picker-tags"
            aria-label={`Selected ${label.toLowerCase()}`}
          >
            {value.map((v) => (
              <li key={v}>
                <span>{v}</span>
                <button
                  type="button"
                  aria-label={`Remove ${v}`}
                  onClick={() => onChange(value.filter((item) => item !== v))}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m4 4 8 8M12 4l-8 8" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="ws-picker-input">
          <input
            ref={input}
            id={id}
            role="combobox"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={open && !full}
            aria-controls={open && !full ? `${id}-list` : undefined}
            aria-activedescendant={
              open && !full && entries[active]
                ? `${id}-option-${active}`
                : undefined
            }
            aria-describedby={`${id}-hint`}
            value={query}
            disabled={full}
            maxLength={150}
            placeholder={full ? `Up to ${limit} selected` : placeholder}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setOpen(true);
                setActive((n) =>
                  entries.length
                    ? !open
                      ? e.key === 'ArrowDown'
                        ? 0
                        : entries.length - 1
                      : (n +
                          (e.key === 'ArrowDown' ? 1 : -1) +
                          entries.length) %
                        entries.length
                    : 0,
                );
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                if (open) add(entries[active]);
                else setOpen(true);
              }
            }}
          />
          <button
            type="button"
            disabled={full}
            aria-label={`Browse ${label.toLowerCase()}`}
            aria-expanded={open && !full}
            onClick={() => {
              if (open) setOpen(false);
              else {
                input.current?.focus();
                setOpen(true);
              }
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </button>
        </div>
      </div>
      <small id={`${id}-hint`}>
        {full ? `Maximum ${limit}. Remove an entry to add another.` : hint}
      </small>
      {attribution}
      {open && !full && (
        <div className="ws-picker-menu">
          <div className="ws-picker-status" role="status" aria-live="polite">
            {loading
              ? 'Finding cities and regions…'
              : error ||
                (entries.length
                  ? 'Choose a suggestion or type your own and press Enter.'
                  : 'No more suggestions. Type a custom entry to add it.')}
          </div>
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            aria-busy={loading}
          >
            {entries.map((entry, i) => (
              <li
                role="option"
                id={`${id}-option-${i}`}
                key={entry.value}
                aria-selected={active === i}
                className={active === i ? 'active' : ''}
                onPointerDown={(e) => e.preventDefault()}
                onPointerMove={() => setActive(i)}
                onClick={() => add(entry)}
              >
                <span>
                  <strong>
                    {entry.custom ? `Add “${entry.label}”` : entry.label}
                  </strong>
                  {entry.detail && <small>{entry.detail}</small>}
                </span>
                <small>{entry.group}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
