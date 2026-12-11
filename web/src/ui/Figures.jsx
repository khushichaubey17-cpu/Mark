import React, { useEffect, useState } from 'react';
import { cx } from '../lib/cx.js';
import { useCountUp } from '../lib/hooks.js';
import { Icon } from './Icon.jsx';
import { Overline } from './Surface.jsx';

/**
 * A number that counts up from zero the first time it appears, then just
 * shows whatever it is told. `format` turns the running value into text.
 */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString(), className }) {
  const shown = useCountUp(value);
  if (value == null || !Number.isFinite(Number(value))) return <span className={className}>-</span>;
  return <span className={className}>{format(shown == null ? 0 : shown)}</span>;
}

/**
 * A score out of 100 as a ring. The arc and its track are two steps of the
 * same hue, so the band reads across the whole ring; the number itself stays
 * in the text colour. The arc draws in once.
 */
export function ScoreRing({ value, max = 100, tone = 'cold', suffix = '', label, className }) {
  const size = 76;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const known = value != null && Number.isFinite(Number(value));
  const ratio = known ? Math.max(0, Math.min(1, Number(value) / max)) : 0;

  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <span
      data-tone={tone}
      role="img"
      aria-label={(label ? label + ': ' : '') + (known ? value + suffix + ' out of ' + max : 'not scored')}
      className={cx('relative inline-grid size-[76px] shrink-0 place-items-center', className)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--tone-soft)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--tone)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - (drawn ? ratio : 0))}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-xl font-semibold tracking-tight text-fg" aria-hidden="true">
        {known ? (
          <span>
            <CountUp value={Number(value)} />
            {suffix ? <span className="text-sm font-medium text-muted">{suffix}</span> : null}
          </span>
        ) : (
          '-'
        )}
      </span>
    </span>
  );
}

/**
 * A score in one line: what it measures, then the number, tinted by its band.
 * Small enough for a board card, legible enough to compare down a column.
 */
export const ScoreChip = React.forwardRef(function ScoreChip({ label, value, tone = 'cold', suffix = '', icon, className, ...rest }, ref) {
  const known = value != null && value !== '';
  return (
    <span
      ref={ref}
      data-tone={tone}
      className={cx('inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-xs bg-tone-soft px-1.5 text-2xs font-medium', className)}
      {...rest}
    >
      {label ? <span className="text-muted">{label}</span> : null}
      {icon ? <Icon icon={icon} className="text-tone-fg" /> : null}
      <span className="tabular font-semibold text-tone-fg">{known ? value + suffix : '-'}</span>
    </span>
  );
});

/** A ratio against a limit, as a thin bar on a track of the same hue. */
export function Meter({ value, max = 100, tone = 'accent', className, label }) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, Number(value || 0) / max)) : 0;
  return (
    <span
      data-tone={tone}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Number(value || 0)}
      aria-label={label}
      className={cx('block h-1.5 overflow-hidden rounded-full bg-tone-soft', className)}
    >
      <span className="block h-full origin-left rounded-full bg-tone scale-x-(--r)" style={{ '--r': ratio }} />
    </span>
  );
}

/**
 * A trend in the space of a word: quiet line, the latest point picked out in
 * the accent. No axes - the tile's number carries the value.
 */
export function Sparkline({ data, className, label }) {
  const w = 96;
  const h = 28;
  const pad = 4;
  const pts = (data || []).map(Number).filter((n) => Number.isFinite(n));
  if (pts.length < 2) return null;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const xy = pts.map((v, i) => [pad + (i * (w - pad * 2)) / (pts.length - 1), h - pad - ((v - min) / span) * (h - pad * 2)]);
  const [lx, ly] = xy[xy.length - 1];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className={cx('shrink-0 overflow-visible', className)}>
      <polyline
        points={xy.map((p) => p.join(',')).join(' ')}
        fill="none"
        stroke="var(--neutral)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lx} cy={ly} r="4" fill="var(--accent-fg)" stroke="var(--panel)" strokeWidth="2" />
    </svg>
  );
}

/**
 * One headline number: its label, the value, and a line of context. The value
 * is always in the text colour - if it needs a state, give it a badge.
 */
export function StatTile({ label, value, note, icon, trend, badge, className, tip, children }) {
  return (
    <div className={cx('flex min-w-0 flex-col gap-1 rounded-lg border border-line bg-panel p-4', className)} title={tip}>
      <div className="flex h-5 items-center gap-2">
        {icon ? <Icon icon={icon} className="text-faint" /> : null}
        <Overline className="min-w-0 flex-1 truncate">{label}</Overline>
        {badge}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 truncate text-2xl font-semibold tracking-tight text-fg">{value}</div>
        {trend}
      </div>
      {note ? <div className="min-h-[18px] text-xs leading-snug text-muted">{note}</div> : null}
      {children}
    </div>
  );
}

/** A figure inside a card: smaller than a tile, for rows of related numbers. */
export function Stat({ label, value, note, className }) {
  return (
    <div className={cx('min-w-0', className)}>
      <Overline>{label}</Overline>
      <div className="mt-1 truncate text-xl font-semibold tracking-tight text-fg">{value}</div>
      {note ? <div className="mt-0.5 text-xs leading-snug text-muted">{note}</div> : null}
    </div>
  );
}

/**
 * A number that glides to each new value, for counters that are watched while
 * they change - a sweep in flight. Lands at once for people who asked for less
 * motion.
 */
export function Ticker({ value, className }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(target);
      return undefined;
    }
    let raf = 0;
    let from = null;
    const start = performance.now();
    const tick = (now) => {
      setShown((cur) => {
        if (from === null) from = cur;
        const t = Math.min(1, (now - start) / 450);
        return from + (target - from) * (1 - Math.pow(1 - t, 3));
      });
      if (now - start < 450) raf = requestAnimationFrame(tick);
      else setShown(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return <span className={className}>{Math.round(shown).toLocaleString()}</span>;
}
