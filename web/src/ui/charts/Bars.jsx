import React from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../../lib/cx.js';
import { Tooltip } from '../Tooltip.jsx';

/**
 * Charts made of horizontal bars.
 *
 * House rules, the same on every chart: a bar is at most 20px thick, square at
 * the baseline and rounded at the data end; touching fills are separated by a
 * 2px gap in the surface colour, never by an outline; labels and values are
 * written in the text colours, never in the bar's colour; and every value a
 * tooltip shows is also printed on the row, so nothing depends on hovering.
 */

const ORDINAL = ['var(--ord-1)', 'var(--ord-2)', 'var(--ord-3)', 'var(--ord-4)', 'var(--ord-5)'];
const STATUS = { good: 'var(--good)', bad: 'var(--bad)', warn: 'var(--warn)', neutral: 'var(--neutral)', accent: 'var(--accent)' };

/** One labelled bar. `ratio` is 0-1 of the track; anything above zero stays visible. With `to` the row is a link. */
function BarRow({ label, sublabel, value, note, ratio, color, tip, labelWidth = 'w-36', to, aside }) {
  const pct = Math.max(0, Math.min(1, ratio || 0)) * 100;
  const Tag = to ? Link : 'div';
  const row = (
    <Tag
      {...(to ? { to } : { tabIndex: 0 })}
      className={cx(
        'group flex min-h-8 items-center gap-3 rounded-xs px-1 py-1 outline-none transition-colors duration-150 hover:bg-wash focus-visible:bg-wash',
        to && 'cursor-pointer'
      )}
    >
      <div className={cx('shrink-0 truncate text-sm text-muted group-hover:text-fg', labelWidth)}>
        {label}
        {sublabel ? <span className="block truncate text-xs text-faint">{sublabel}</span> : null}
      </div>
      {aside}
      <div className="h-5 min-w-0 flex-1 border-l border-line-strong">
        {pct > 0 ? <div className="h-full min-w-0.5 rounded-r-xs bg-(color:--bar) w-(--w)" style={{ '--w': pct + '%', '--bar': color }} /> : null}
      </div>
      <div className="w-28 shrink-0 text-right text-sm">
        <span className="tabular font-medium text-fg">{value}</span>
        {note ? <span className="tabular ml-1.5 text-xs text-muted">{note}</span> : null}
      </div>
    </Tag>
  );
  return tip ? (
    <Tooltip content={tip} side="top" align="start">
      {row}
    </Tooltip>
  ) : (
    row
  );
}

/**
 * Ordered stages, each a bar of how many reached it. Stage order is carried by
 * one hue stepping light to dark; a stage that is an outcome (won, lost) wears
 * its status colour instead and is named in words beside it.
 *
 * steps: [{ key, label, count, tone?: 'good' | 'bad', hint? }]
 */
export function FunnelBars({ steps, className, unit = 'leads', showStepRate = true, labelWidth }) {
  const max = Math.max(1, ...steps.map((s) => Number(s.count) || 0));
  let ordinal = 0;
  return (
    <div role="list" aria-label="Funnel" className={cx('flex flex-col', className)}>
      {steps.map((s, i) => {
        const count = Number(s.count) || 0;
        const prev = i > 0 ? Number(steps[i - 1].count) || 0 : null;
        const rate = prev ? Math.round((count / prev) * 100) : null;
        const color = s.tone ? STATUS[s.tone] : ORDINAL[Math.min(ordinal++, ORDINAL.length - 1)];
        const tip =
          s.label + ': ' + count.toLocaleString() + ' ' + unit +
          (s.hint ? '\n' + s.hint : '') +
          (showStepRate && rate != null ? '\n' + rate + '% of ' + steps[i - 1].label.toLowerCase() : '');
        return (
          <div role="listitem" key={s.key || s.label}>
            <BarRow
              label={s.label}
              value={count.toLocaleString()}
              note={s.note ?? (showStepRate && rate != null ? rate + '%' : undefined)}
              ratio={count / max}
              color={color}
              tip={tip}
              labelWidth={labelWidth}
              to={s.to}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Parts compared with each other, largest first, all in one hue - length does
 * the comparing. A row may carry a `tone` when it means something different
 * in kind (a loss that comes back on its own, say), and then says so in words.
 *
 * rows: [{ key, label, value, display?, note?, tone?, hint? }]
 */
export function BarList({ rows, className, color = 'var(--ord-3)', labelWidth, max: givenMax }) {
  const max = givenMax ?? Math.max(1, ...rows.map((r) => Number(r.value) || 0));
  return (
    <div role="list" className={cx('flex flex-col', className)}>
      {rows.map((r) => (
        <div role="listitem" key={r.key || r.label}>
          <BarRow
            label={r.label}
            sublabel={r.sublabel}
            value={r.display ?? Number(r.value || 0).toLocaleString()}
            note={r.note}
            ratio={(Number(r.value) || 0) / max}
            color={r.tone ? STATUS[r.tone] : color}
            tip={r.hint ? r.label + ': ' + (r.display ?? r.value) + '\n' + r.hint : undefined}
            labelWidth={labelWidth}
            to={r.to}
            aside={r.aside}
          />
        </div>
      ))}
    </div>
  );
}

const CATEGORICAL = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)', 'var(--viz-6)', 'var(--viz-7)', 'var(--viz-8)'];

/**
 * One whole split into a few named parts: a single thin bar with a 2px gap
 * between segments, and a legend that carries every name and number - so the
 * bar never has to be read by colour alone. Colours are the categorical slots
 * in their fixed order; a part keeps its slot whatever its size.
 *
 * parts: [{ key, label, value, of?, hint? }]
 */
export function SegmentedBar({ parts, className, total: givenTotal, legend = true, unit = '' }) {
  const total = givenTotal ?? parts.reduce((n, p) => n + (Number(p.value) || 0), 0);
  return (
    <div className={className}>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => p.label + ' ' + p.value).join(', ')}>
        {parts.map((p, i) =>
          Number(p.value) > 0 ? (
            <Tooltip key={p.key || p.label} content={p.label + ': ' + p.value + (p.of != null ? ' of ' + p.of : '') + unit + (p.hint ? '\n' + p.hint : '')}>
              <span className="h-full min-w-0.5 bg-(color:--seg) w-(--w)" style={{ '--w': total > 0 ? (Number(p.value) / total) * 100 + '%' : '0%', '--seg': CATEGORICAL[i % CATEGORICAL.length] }} />
            </Tooltip>
          ) : null
        )}
      </div>
      {legend ? (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {parts.map((p, i) => (
            <li key={p.key || p.label} className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-[2px] bg-(color:--seg)" style={{ '--seg': CATEGORICAL[i % CATEGORICAL.length] }} aria-hidden="true" />
              <span className="text-muted">{p.label}</span>
              <span className="tabular font-medium text-fg">
                {p.value}
                {p.of != null ? <span className="font-normal text-faint"> / {p.of}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
