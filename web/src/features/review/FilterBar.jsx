import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { VALUE_TIER_MEANING } from '../../lib/bands.js';
import { clock, dayMonth } from '../../lib/format.js';
import { Chip, Kbd } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { SearchInput } from '../../ui/Field.jsx';
import { Select } from '../../ui/Select.jsx';
import { Tooltip } from '../../ui/Tooltip.jsx';

/**
 * Filters for a queue of several hundred leads.
 *
 * Every option carries its own count, from the server's facets: each one is
 * counted with every other filter applied - the queue's and the ones picked
 * here - so the number next to an option is exactly what picking it returns,
 * and the numbers narrow as filters are added. The counts also tell you where
 * the work is: "218 of 1,766 have a phone" decides where a rep should start.
 *
 * `fixed` is the queue's own filters. A chip the queue already decides (Has
 * phone in "Close this week") would do nothing, so it is not shown.
 *
 * `onChange` takes a patch, not the whole filter set, so a change can never be
 * written over by a stale copy of the others.
 */
export const FILTER_KEYS = ['search', 'runId', 'locality', 'category', 'valueTier', 'hasPhone', 'hasMobile', 'hasWebsite', 'hasReviews'];

const SEARCH_DELAY_MS = 300;

/** A selected option stays in its list even when the other filters leave nothing for it. */
function withSelected(options, value, label) {
  if (!value || options.some((o) => o.value === value)) return options;
  return [{ value, label, count: 0 }, ...options];
}

function sweepLabel(a) {
  if (!a.createdAt) return a.label;
  // Two sweeps of the same area are only told apart by when they ran.
  return a.label + ' - ' + dayMonth(a.createdAt) + ', ' + clock(a.createdAt);
}

export default function FilterBar({ facets, value, fixed = {}, onChange, onClear, resultCount, totalCount, shownCount, searchRef }) {
  const f = value;
  const chips = facets?.chips;

  // Typing searches after a pause, not on every keystroke.
  const [search, setSearch] = useState(f.search || '');
  useEffect(() => {
    setSearch(f.search || '');
  }, [f.search]);
  useEffect(() => {
    if (search === (f.search || '')) return undefined;
    const t = setTimeout(() => onChange({ search: search.trim() ? search : '' }), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const toggle = (key, v) => onChange({ [key]: f[key] === v ? '' : v });
  const toggleIn = (key, v) => {
    const cur = f[key] ? f[key].split(',') : [];
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    onChange({ [key]: next.join(',') });
  };
  const has = (key, v) => (f[key] ? f[key].split(',').includes(v) : false);
  const shows = (key) => !fixed[key];

  const activeCount = FILTER_KEYS.filter((k) => f[k]).length;

  const areas = withSelected(facets?.areas || [], f.runId, 'Selected sweep');
  const localities = withSelected(facets?.localities || [], f.locality, f.locality);
  const categories = withSelected(facets?.categories || [], f.category, (f.category || '').replace(/_/g, ' '));

  const chip = (key, v, label, n, tip) => (
    <Tooltip content={tip}>
      <Chip selected={f[key] === v} count={facets ? n : 'pending'} onClick={() => toggle(key, v)}>
        {label}
      </Chip>
    </Tooltip>
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          ref={searchRef}
          className="w-64"
          aria-label="Search name or address"
          placeholder="Search name or address"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onClear={() => {
            setSearch('');
            onChange({ search: '' });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onChange({ search });
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
          hint={<Kbd>/</Kbd>}
        />

        <Select
          aria-label="Sweep"
          title="Which sweep found these leads first"
          className="w-60"
          value={f.runId || ''}
          onChange={(v) => onChange({ runId: v })}
          options={[{ value: '', label: 'All sweeps' }, ...areas.map((a) => ({ value: a.value, label: sweepLabel(a), count: a.count }))]}
        />

        <Select
          aria-label="Locality"
          title="Neighbourhood as recorded on the listing"
          className="w-52"
          value={f.locality || ''}
          onChange={(v) => onChange({ locality: v })}
          options={[{ value: '', label: 'All localities' }, ...localities.map((l) => ({ value: l.value, label: l.label, count: l.count }))]}
        />

        <Select
          aria-label="Category"
          className="w-56"
          value={f.category || ''}
          onChange={(v) => onChange({ category: v })}
          options={[
            { value: '', label: 'All categories' },
            ...categories.map((cat) => ({ value: cat.value, label: (cat.tier ? cat.tier + ' · ' : '') + cat.label, count: cat.count })),
          ]}
        />

        <span className="flex-1" />

        <span className="text-sm text-muted" aria-live="polite">
          {resultCount != null ? (
            <>
              <strong className="tabular font-semibold text-fg">{resultCount.toLocaleString()}</strong> match
              {totalCount != null && resultCount !== totalCount ? <span className="tabular text-faint"> of {totalCount.toLocaleString()}</span> : null}
              {/* the list is paged, so say so rather than implying you can see them all */}
              {shownCount != null && shownCount < resultCount ? <span className="tabular text-faint"> · showing {shownCount}</span> : null}
            </>
          ) : null}
        </span>

        {activeCount > 0 ? (
          <Button
            size="sm"
            variant="ghost"
            icon={X}
            title="Clear every filter"
            // the typed-but-not-yet-applied search goes too, or its timer would put it back
            onClick={() => {
              setSearch('');
              onClear();
            }}
          >
            Clear {activeCount}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {shows('valueTier') ? (
          <>
            <span className="mr-1 text-xs text-faint">Value</span>
            {/* The three tiers are always there; until the counts arrive they hold their place. */}
            {(facets?.tiers || [{ value: 'T1', count: 'pending' }, { value: 'T2', count: 'pending' }, { value: 'T3', count: 'pending' }]).map((t) => (
              <Tooltip key={t.value} content={VALUE_TIER_MEANING[t.value] || VALUE_TIER_MEANING.T3}>
                <Chip selected={has('valueTier', t.value)} count={t.count} onClick={() => toggleIn('valueTier', t.value)}>
                  {t.value}
                </Chip>
              </Tooltip>
            ))}
            <span className="mx-1.5 h-4 w-px bg-line-strong" aria-hidden="true" />
          </>
        ) : null}

        <span className="mr-1 text-xs text-faint">Already known</span>

        {shows('hasPhone')
          ? chip('hasPhone', 'true', 'Has phone', chips?.hasPhone.true, 'A number that can actually be dialled is on file - the fastest to turn into calls')
          : null}

        {shows('hasMobile')
          ? chip('hasMobile', 'true', 'Mobile / WhatsApp', chips?.hasMobile.true, 'A mobile number, or the WhatsApp number on their own website - message the owner today')
          : null}

        {shows('hasWebsite') ? (
          <>
            {chip('hasWebsite', 'true', 'Has website', chips?.hasWebsite.true, 'A site of their own')}
            {chip('hasWebsite', 'false', 'No website', chips?.hasWebsite.false, 'Confirmed: no site at all, or only a social page standing in for one - the single easiest thing to sell')}
            {chip('hasWebsite', 'unknown', 'Website unknown', chips?.hasWebsite.unknown, 'No site on record, but nobody has confirmed there is none - check Maps before pitching a website')}
          </>
        ) : null}

        {shows('hasReviews') ? (
          <>
            {chip('hasReviews', 'false', 'Needs reviews', chips?.hasReviews.false, 'Missing the review count, which is the entire demand score')}
            {chip('hasReviews', 'true', 'Enriched', chips?.hasReviews.true, 'Review count on file')}
          </>
        ) : null}
      </div>
    </div>
  );
}
