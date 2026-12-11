import React, { useState } from 'react';
import { Check, CircleAlert, ExternalLink, MapPin } from 'lucide-react';
import api from '../../api.js';
import { priceBand } from '../../lib/format.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { Field, Input } from '../../ui/Field.jsx';
import { Callout } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';

/* ---------------- lookups ---------------- */

export function describeMaps(r) {
  if (r.skipped) return r.skipped;
  if (r.match === 'strong') return 'Found on Google Maps' + (r.written?.length ? ' - updated ' + r.written.join(', ') : ' - nothing new') + '.';
  if (r.match === 'medium') return 'Possibly found on Maps as "' + r.found?.name + '" - check the values below before accepting them.';
  return 'Not found on Google Maps under this name.';
}

/** One sentence for either route: Instagram's own API, or a Google search. */
export function describeSocial(r) {
  if (typeof r.skipped === 'string') return r.skipped;
  if (r.via === 'instagram_api') {
    const ig = r.instagram || {};
    if (!ig.found) return 'Instagram: ' + (ig.reason || 'not a public business account') + '.';
    return '@' + ig.username + ': ' + Number(ig.followers || 0).toLocaleString() + ' followers' + (r.written ? ', saved.' : ' - check it is theirs below.');
  }
  if (r.skipped) return r.reason || 'Social search did not run.';
  const parts = [];
  if (r.handle) parts.push('@' + r.handle);
  if (r.written && r.written.length) parts.push('saved ' + r.written.join(', ').replace(/_/g, ' '));
  if (r.candidates && r.candidates.length) parts.push('check the found values below');
  if (r.instagram && r.instagram.found) parts.push(Number(r.instagram.followers || 0).toLocaleString() + ' followers from Instagram');
  return parts.length ? parts.join(' - ') + '.' : r.reason || 'Nothing new found.';
}

export function describeApp(r) {
  if (typeof r.skipped === 'string') return r.skipped;
  return (r.found ? { no_app: 'No app', has_app: 'Has an app', white_label: 'Rented app', unclear: 'Possible app' }[r.found] + ': ' : '') + r.summary;
}

/**
 * A lookup that runs while you wait. The button itself carries the state -
 * idle, running, done, failed - and the full sentence about what was found
 * goes to a toast.
 */
export function LookupButton({ label, icon, run, onDone, describe }) {
  const toast = useToast();
  const [state, setState] = useState('idle');
  const running = state === 'running';
  return (
    <Button
      size="sm"
      icon={state === 'done' ? Check : state === 'failed' ? CircleAlert : icon}
      loading={running}
      aria-live="polite"
      onClick={async () => {
        setState('running');
        try {
          toast.info(describe(await run()));
          await onDone();
          setState('done');
        } catch (e) {
          toast.error(e);
          setState('failed');
        }
        setTimeout(() => setState('idle'), 2400);
      }}
    >
      {running ? 'Looking up' : state === 'done' ? 'Done' : state === 'failed' ? 'Failed' : label}
    </Button>
  );
}

/* ---------------- app check ---------------- */

const STORE_LABEL = { google_play: 'Google Play', app_store: 'App Store' };

/**
 * What the app check found. With no app, the pitch and the package; either
 * way the links it found, and a person's word, which a later check never
 * overwrites.
 */
export function AppBanner({ lead, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const a = lead.app;
  const tone = a.status === 'no_app' ? 'good' : a.status === 'has_app' || a.status === 'white_label' ? 'bad' : 'info';
  const links = [...(a.apps || []), ...(a.possible || [])].filter((x) => x.url);
  const mark = async (status) => {
    setBusy(true);
    try {
      await api.patchLead(lead.id, { app_status: status });
      toast.success(status === 'no_app' ? 'Marked as no app.' : 'Marked as having an app.');
      await onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Callout tone={tone}>
      <div>
        <strong className="font-semibold">App: {a.label}</strong>
        {a.byPerson ? <span className="text-muted"> (a person checked)</span> : null}
        {a.checkedAt ? <span className="text-xs text-muted"> · checked {a.checkedAt.slice(0, 10)}</span> : null}
      </div>
      {a.summary ? <div className="mt-0.5 text-sm text-muted">{a.summary}</div> : null}
      {a.line ? (
        <div className="mt-1.5">
          <strong className="font-semibold">Pitch:</strong> {a.line}
        </div>
      ) : null}
      {a.package ? (
        <div className="mt-0.5 text-xs text-muted">
          {a.package.name} · <span className="tabular">{priceBand(a.package, '')}</span>
        </div>
      ) : null}
      {links.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {links.map((x) => (
            <a key={x.store + x.id} href={x.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-fg underline-offset-2 hover:underline">
              {(x.title || x.id) + ' (' + (STORE_LABEL[x.store] || 'store') + ')'}
              <Icon icon={ExternalLink} />
            </a>
          ))}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {a.status !== 'no_app' ? (
          <Button size="sm" disabled={busy} onClick={() => mark('no_app')}>
            I checked - no app
          </Button>
        ) : null}
        {a.status !== 'has_app' ? (
          <Button size="sm" disabled={busy} onClick={() => mark('has_app')}>
            They have an app
          </Button>
        ) : null}
      </div>
    </Callout>
  );
}

/* ---------------- exclusions ---------------- */

/** Why this is not a prospect - and the way back if the rule got it wrong. */
export function ExclusionBanner({ lead, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Callout
      tone="bad"
      title={lead.exclusionLabel + '.'}
      actions={
        <Button
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api.setExclusion(lead.id, { exclusion: 'none' });
              toast.success('Included. It will not be excluded again.');
              await onDone();
            } catch (e) {
              toast.error(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Wrong - include it
        </Button>
      }
    >
      {lead.exclusion_reason}
    </Callout>
  );
}

/* ---------------- found values ---------------- */

const FIELD_LABEL = {
  phone: 'Phone', website: 'Website', review_count: 'Google reviews', rating: 'Rating', ig_handle: 'Instagram', ig_followers: 'Instagram followers',
  li_followers: 'LinkedIn followers', fb_followers: 'Facebook followers', years_in_business: 'Years trading', locations_count: 'Locations',
};

/**
 * Values a lookup found but would not write on its own. One click puts each on
 * the lead as a person's decision, with its source kept.
 */
export function Candidates({ lead, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const entries = Object.entries(lead.candidates || {});

  const resolve = async (field, accept) => {
    setBusy(field);
    try {
      await api.resolveCandidate(lead.id, field, accept);
      toast.success(accept ? (FIELD_LABEL[field] || field) + ' saved and rescored.' : 'Dismissed.');
      await onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Callout tone="info" title="Found, needs your OK.">
      Check each against its source before accepting.
      <ul className="mt-2 flex flex-col gap-2">
        {entries.map(([field, c]) => (
          <li key={field} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="w-32 shrink-0 text-xs text-muted">{FIELD_LABEL[field] || field}</span>
            <strong className="font-semibold">
              {field === 'ig_handle' ? (
                <a href={'https://www.instagram.com/' + encodeURIComponent(c.value) + '/'} target="_blank" rel="noreferrer" className="text-accent-fg underline-offset-2 hover:underline">
                  @{c.value}
                </a>
              ) : (
                String(c.value)
              )}
            </strong>
            {c.source && /^https?:/.test(c.source) ? (
              <a className="inline-flex items-center gap-1 text-xs text-accent-fg underline-offset-2 hover:underline" href={c.source} target="_blank" rel="noreferrer">
                source <Icon icon={ExternalLink} />
              </a>
            ) : null}
            {c.note ? <span className="text-xs text-muted">{c.note}</span> : null}
            <span className="flex-1" />
            <Button size="sm" variant="primary" disabled={busy === field} onClick={() => resolve(field, true)}>
              Accept
            </Button>
            <Button size="sm" variant="ghost" disabled={busy === field} onClick={() => resolve(field, false)}>
              Dismiss
            </Button>
          </li>
        ))}
      </ul>
    </Callout>
  );
}

/* ---------------- verification gate ---------------- */

/**
 * A lead that has not reached "qualified" cannot be sold to, whatever it
 * scores. This says which step it is stuck at and offers the way through:
 * check it on Maps, type what you find, and it is rescored on the spot.
 */
export function VerifyBanner({ lead, onDone }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ phone: '', review_count: '', rating: '', ig_followers: '', years_in_business: '', website: '' });
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const verify = async () => {
    setBusy(true);
    try {
      const payload = { exists: true };
      for (const [k, v] of Object.entries(form)) if (v !== '') payload[k] = ['phone', 'website'].includes(k) ? v : Number(v);
      const j = await api.verifyLead(lead.id, payload);
      toast.success('Verified. Score is now ' + j.score.score + ' (tier ' + j.score.tier + ').');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    setBusy(true);
    try {
      await api.verifyLead(lead.id, { exists: false });
      toast.info('Marked as not real.');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const rejected = lead.discovery_status === 'rejected';
  // An exclusion already says why, with the way back, in its own banner.
  const message =
    rejected && lead.exclusionLabel ? null : rejected ? (
      <Callout tone="bad" title="Rejected.">
        {lead.disqualify_reason}
      </Callout>
    ) : lead.discovery_status === 'discovered' ? (
      <Callout tone="bad" title="Existence not confirmed.">
        This business was suggested by the model from memory, not read from a directory. It may not exist. Open Maps, confirm it is real, and
        copy the phone number across before anyone calls it.
      </Callout>
    ) : (
      <Callout tone="warn" title="Real, but not ready.">
        {lead.disqualify_reason || 'Needs more evidence before a rep can work it.'}
      </Callout>
    );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-3">
      {message}

      {lead.missingData?.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">Still missing:</span>
          {lead.missingData.map((m, i) => (
            <Badge key={i} tone="neutral">
              {m}
            </Badge>
          ))}
        </div>
      ) : null}

      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" icon={MapPin} href={lead.maps_url} target="_blank" rel="noreferrer" onClick={() => setOpen(true)}>
            Check on Maps
          </Button>
          <Button size="sm" onClick={() => setOpen(true)}>
            Enter details
          </Button>
          <span className="flex-1" />
          <Button size="sm" variant="danger" onClick={reject} disabled={busy}>
            Not real
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone" required>
              <Input type="text" placeholder="+91 20 1234 5678" value={form.phone} onChange={set('phone')} />
            </Field>
            <Field label="Website">
              <Input type="text" placeholder="optional" value={form.website} onChange={set('website')} />
            </Field>
          </div>
          <div className="grid grid-cols-4 gap-3">
            <Field label="Reviews">
              <Input type="number" numeric value={form.review_count} onChange={set('review_count')} />
            </Field>
            <Field label="Rating">
              <Input type="number" numeric step="0.1" value={form.rating} onChange={set('rating')} />
            </Field>
            <Field label="IG followers">
              <Input type="number" numeric value={form.ig_followers} onChange={set('ig_followers')} />
            </Field>
            <Field label="Years">
              <Input type="number" numeric value={form.years_in_business} onChange={set('years_in_business')} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" onClick={verify} loading={busy} disabled={busy || !form.phone}>
              {busy ? 'Saving' : 'Verify and rescore'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <span className="flex-1" />
            <Button size="sm" variant="danger" onClick={reject} disabled={busy}>
              Not real
            </Button>
          </div>
          <p className="text-xs text-muted">Reviews and rating drive most of the score. Filling them in is what turns a C into an A.</p>
        </div>
      )}
    </div>
  );
}
