import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../../lib/cx.js';
import { Tooltip } from '../Tooltip.jsx';

/**
 * Vertical columns on one baseline: a time series by day, or ordered bins.
 *
 * House rules, the same as the bar charts: a column is at most 24px wide,
 * square at the baseline and rounded at its data end; gridlines are solid
 * hairlines; every label and value is written in the text colours, never in a
 * column's colour. The hit target is the whole slot, not the painted column,
 * and it carries the same details on hover and on keyboard focus. The value of
 * every column is also reachable without hovering, through `table`.
 *
 * data: [{ key, label, value, tick?, color?, tip?, to? }]
 *   label - the full name of the slot ("Tue 11 Nov", "70-79")
 *   tick  - what to print under it; omit to leave that slot unlabelled
 *   color - a CSS colour for this column (defaults to `color`)
 *   tip   - extra lines for the tooltip under the value
 *   to    - a route; the column becomes a link there
 */

/** A clean axis maximum and its ticks: 0, step, 2·step... with 2-4 steps. */
function niceScale(max) {
  if (max <= 0) return { top: 4, ticks: [0, 2, 4] };
  const raw = max / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || 10 * pow;
  const whole = Math.max(1, Math.round(step));
  const top = Math.ceil(max / whole) * whole;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += whole) ticks.push(v);
  return { top, ticks };
}

const fmt = (v) => (v >= 10000 ? (v / 1000).toFixed(v >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K' : Number(v).toLocaleString());

/** `compact` drops the y axis and the gridlines (bar tops are then read from the tooltip or the tile's own figure) - for charts inside a stat tile. */
export function Columns({ data, height = 168, color = 'var(--accent)', unit = '', label, className, emptyText = 'Nothing yet', compact = false }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(0, ...data.map((d) => Number(d.value) || 0));
  const { top, ticks } = niceScale(max);
  const empty = max === 0;

  return (
    // Top padding leaves room for the highest axis label, which is centred on its gridline.
    <div className={cx('relative', !compact && 'pt-2', className)} role="figure" aria-label={label}>
      <div className="flex gap-2">
        {/* y axis: round numbers, right-aligned, recessive */}
        <div className={cx('relative w-8 shrink-0 text-right text-2xs text-faint tabular', compact && 'hidden')} style={{ height }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2 bottom-(--b)" style={{ '--b': (t / top) * 100 + '%' }}>
              {fmt(t)}
            </span>
          ))}
        </div>

        <div className="relative min-w-0 flex-1">
          <div className="relative" style={{ height }}>
            {/* hairline grid, the baseline one step stronger */}
            {ticks.filter((t) => !compact || t === 0).map((t) => (
              <span
                key={t}
                aria-hidden="true"
                className={cx('absolute inset-x-0 h-px bottom-(--b)', t === 0 ? 'bg-line-strong' : 'bg-viz-grid')}
                style={{ '--b': (t / top) * 100 + '%' }}
              />
            ))}

            {empty ? (
              <div className={cx('absolute inset-0 grid place-items-center text-muted', compact ? 'text-xs' : 'text-sm')}>{emptyText}</div>
            ) : null}

            <ol className="absolute inset-0 flex items-stretch" aria-label={label}>
              {data.map((d, i) => {
                const v = Number(d.value) || 0;
                const h = top > 0 ? (v / top) * 100 : 0;
                const tip = (
                  <span className="block">
                    <span className="block text-sm font-semibold tabular">
                      {Number(v).toLocaleString()}
                      {unit ? ' ' + unit : ''}
                    </span>
                    <span className="block text-tooltip-fg/80">{d.label}</span>
                    {d.tip ? <span className="mt-1 block whitespace-pre-line text-tooltip-fg/80">{d.tip}</span> : null}
                  </span>
                );
                const name = d.label + ': ' + v.toLocaleString() + (unit ? ' ' + unit : '');
                const inner = (
                  <span className="relative flex h-full w-full items-end justify-center">
                    {/* the slot lights up a little under the pointer, so the reader sees what they are on */}
                    <span className={cx('absolute inset-x-0.5 inset-y-0 rounded-xs transition-colors duration-150', hover === i ? 'bg-wash' : '')} aria-hidden="true" />
                    {v > 0 ? (
                      <span
                        aria-hidden="true"
                        className={cx(
                          'relative w-[min(24px,calc(100%-6px))] min-h-0.5 rounded-t-xs transition-[filter,height] duration-300 ease-out h-(--h) bg-(color:--c)',
                          hover === i && 'brightness-125'
                        )}
                        style={{ '--h': h + '%', '--c': d.color || color }}
                      />
                    ) : null}
                  </span>
                );
                const cls = 'relative block h-full min-w-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-accent-fg rounded-xs';
                const events = { onMouseEnter: () => setHover(i), onMouseLeave: () => setHover(null), onFocus: () => setHover(i), onBlur: () => setHover(null) };
                return (
                  <li key={d.key ?? i} className="flex min-w-0 flex-1">
                    <Tooltip content={tip} side="top">
                      {d.to ? (
                        <Link to={d.to} aria-label={name} className={cx(cls, 'cursor-pointer')} {...events}>
                          {inner}
                        </Link>
                      ) : (
                        <span tabIndex={0} role="img" aria-label={name} className={cls} {...events}>
                          {inner}
                        </span>
                      )}
                    </Tooltip>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* x axis: only the slots that carry a tick are labelled. A label is
              centred on its slot and may spill over the unlabelled ones beside
              it, so a narrow day never cuts a date short. The last label hugs
              the right edge so it is never clipped. */}
          <div className="mt-1.5 flex h-4 text-2xs text-faint" aria-hidden="true">
            {data.map((d, i) => (
              <span key={d.key ?? i} className="relative min-w-0 flex-1">
                {d.tick ? (
                  <span
                    className={cx(
                      'absolute top-0 whitespace-nowrap',
                      i === data.length - 1 ? 'right-0' : i === 0 ? 'left-0' : 'left-1/2 -translate-x-1/2',
                      hover === i && 'text-fg'
                    )}
                  >
                    {d.tick}
                  </span>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The same data as a plain table - the way to read every value without a pointer. */
export function ColumnsTable({ data, valueLabel = 'Value', extra }) {
  return (
    <div className="max-h-56 overflow-auto rounded-md border border-line">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th scope="col" className="sticky top-0 h-8 border-b border-line bg-panel px-3 text-left text-2xs font-medium uppercase tracking-wider text-faint">
              Period
            </th>
            <th scope="col" className="sticky top-0 h-8 border-b border-line bg-panel px-3 text-right text-2xs font-medium uppercase tracking-wider text-faint">
              {valueLabel}
            </th>
            {(extra || []).map((e) => (
              <th key={e.key} scope="col" className="sticky top-0 h-8 border-b border-line bg-panel px-3 text-right text-2xs font-medium uppercase tracking-wider text-faint">
                {e.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={d.key ?? i} className="border-b border-line last:border-b-0">
              <th scope="row" className="px-3 py-1.5 text-left font-normal text-muted">
                {d.label}
              </th>
              <td className="tabular px-3 py-1.5 text-right text-fg">{Number(d.value || 0).toLocaleString()}</td>
              {(extra || []).map((e) => (
                <td key={e.key} className="tabular px-3 py-1.5 text-right text-muted">
                  {Number(d[e.key] || 0).toLocaleString()}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
