import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as D from '@radix-ui/react-dialog';
import { ExternalLink, MapPin, X } from 'lucide-react';
import api from '../../api.js';
import { Icon } from '../../ui/Icon.jsx';
import { Badge, Kbd } from '../../ui/Badge.jsx';
import { Button } from '../../ui/Button.jsx';
import { keepOpenForToasts } from '../../ui/Dialog.jsx';
import { Checkbox, Field, Input } from '../../ui/Field.jsx';
import { Callout, Progress } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { ValueTier } from '../lead/pips.jsx';

const LINK = 'inline-flex items-center gap-1 text-accent-fg underline-offset-2 hover:underline';

/**
 * Bulk verification, built for speed.
 *
 * The drawer is fine for working one lead you care about. It is hopeless for
 * the 300 sitting in the queue after a sweep - open, read, type, close, repeat
 * is about a minute each and nobody will ever do it.
 *
 * This is the other mode: one lead on screen, nothing else, the Maps tab one
 * key away, three fields, and Enter to move on. Roughly fifteen seconds a
 * lead, and hands never leave the keyboard.
 *
 * The review count is the field that matters. It is the whole demand score, and
 * until it is filled in every lead in the queue scores identically - which is
 * why the queue looks like an undifferentiated wall in the first place.
 */
export default function FastVerify({ queue, onClose, onProgress }) {
  const toast = useToast();
  const [i, setI] = useState(0);
  const [form, setForm] = useState({ review_count: '', rating: '', phone: '', ig_followers: '', website: '' });
  const [noWebsite, setNoWebsite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState({ verified: 0, rejected: 0, skipped: 0 });
  const [mapsOpened, setMapsOpened] = useState(false);
  const firstField = useRef(null);

  const lead = queue[i];

  const reset = useCallback((l) => {
    setForm({
      review_count: l?.review_count ?? '',
      rating: l?.rating ?? '',
      phone: l?.phone ?? '',
      ig_followers: l?.ig_followers ?? '',
      website: l?.website ?? '',
    });
    setNoWebsite(l?.website_status === 'none');
    setMapsOpened(false);
    setTimeout(() => firstField.current?.focus(), 30);
  }, []);

  useEffect(() => {
    reset(lead);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id]);

  const advance = useCallback(() => {
    if (i + 1 >= queue.length) {
      toast.success('Queue finished.');
      onClose();
    } else {
      setI((n) => n + 1);
    }
  }, [i, queue.length, onClose, toast]);

  const mapsUrl =
    lead &&
    'https://www.google.com/maps/search/' + encodeURIComponent([lead.name, lead.locality, lead.address].filter(Boolean).slice(0, 2).join(' '));

  const save = async () => {
    if (!lead || busy) return;
    if (!form.phone) {
      toast.error('A phone number is required - without one there is nothing for a rep to call.');
      return;
    }
    setBusy(true);
    try {
      const payload = { exists: true, phone: form.phone };
      if (form.review_count !== '') payload.review_count = Number(form.review_count);
      if (form.rating !== '') payload.rating = Number(form.rating);
      if (form.ig_followers !== '') payload.ig_followers = Number(form.ig_followers);
      // Confirming there is no website is real information, and distinct from
      // nobody having looked. Send it explicitly.
      if (form.website !== '') payload.website = form.website;
      else if (noWebsite) payload.website_status = 'none';

      const r = await api.verifyLead(lead.id, payload);
      setDone((d) => ({ ...d, verified: d.verified + 1 }));
      onProgress?.();
      if (r.score.discovery_status === 'qualified') {
        toast.success(lead.name + ' qualified at ' + r.score.score + '.');
      }
      advance();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (!lead || busy) return;
    setBusy(true);
    try {
      await api.verifyLead(lead.id, { exists: false });
      setDone((d) => ({ ...d, rejected: d.rejected + 1 }));
      onProgress?.();
      advance();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    setDone((d) => ({ ...d, skipped: d.skipped + 1 }));
    advance();
  };

  // Escape is handled by the dialog itself. Everything else is here.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save();
        return;
      }
      // Alt-modified so they cannot fire while typing a business name.
      if (e.altKey && (e.key === 'x' || e.key === 'X')) {
        e.preventDefault();
        reject();
      }
      if (e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        skip();
      }
      if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        window.open(mapsUrl, '_blank', 'noopener');
        setMapsOpened(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id, form, busy, mapsUrl, noWebsite]);

  if (!lead) return null;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pct = Math.round((i / queue.length) * 100);
  const touched = done.verified + done.rejected + done.skipped;
  const search = (q) => 'https://www.google.com/search?q=' + encodeURIComponent(q);

  return (
    <D.Root open onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Content
          onPointerDownOutside={keepOpenForToasts}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            firstField.current?.focus();
          }}
          className="canvas fixed inset-0 z-50 flex flex-col outline-none data-[state=open]:animate-fade-in"
        >
          <D.Title className="sr-only">Verify fast</D.Title>
          <D.Description className="sr-only">One lead at a time. Enter saves and moves to the next.</D.Description>

          <header className="flex h-(--topbar-h) shrink-0 items-center gap-3 border-b border-line px-5">
            <strong className="text-sm font-semibold">Verifying</strong>
            <span className="tabular text-sm text-muted">
              {i + 1} of {queue.length}
            </span>
            <span className="flex-1" />
            <Badge tone="good" className="tabular">
              {done.verified} verified
            </Badge>
            {done.rejected > 0 ? (
              <Badge tone="bad" className="tabular">
                {done.rejected} not real
              </Badge>
            ) : null}
            {done.skipped > 0 ? (
              <Badge tone="neutral" className="tabular">
                {done.skipped} skipped
              </Badge>
            ) : null}
            <Button variant="ghost" size="sm" icon={X} onClick={onClose}>
              Done <Kbd>Esc</Kbd>
            </Button>
          </header>
          <Progress value={pct} label="Queue progress" className="h-1 shrink-0 rounded-none" />

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div key={lead.id} className="mx-auto flex w-full max-w-[660px] animate-rise flex-col gap-5 px-5 pb-16 pt-10">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="min-w-0 truncate text-2xl font-semibold tracking-tight text-fg">{lead.name}</h2>
                  <ValueTier tier={lead.valueTier} />
                </div>
                <p className="mt-1 text-sm text-muted">{[lead.category, lead.locality, lead.address].filter(Boolean).join(' · ')}</p>
              </div>

              {lead.website_status === 'unknown' ? (
                <Callout tone="warn">
                  Nobody has checked whether this business has a website. It is not scored as a gap until somebody does - a missing record is
                  not the same as a missing website.
                </Callout>
              ) : null}

              <Button
                size="lg"
                block
                variant={mapsOpened ? 'secondary' : 'primary'}
                icon={MapPin}
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => setMapsOpened(true)}
              >
                {mapsOpened ? 'Maps opened - reopen' : 'Open on Google Maps'}
                <span className="ml-1 inline-flex gap-1">
                  <Kbd inverse={!mapsOpened}>Alt</Kbd>
                  <Kbd inverse={!mapsOpened}>M</Kbd>
                </span>
              </Button>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Reviews" hint="The number that matters">
                  <Input ref={firstField} size="lg" numeric type="number" value={form.review_count} onChange={set('review_count')} placeholder="e.g. 380" />
                </Field>
                <Field label="Rating">
                  <Input size="lg" numeric type="number" step="0.1" value={form.rating} onChange={set('rating')} placeholder="4.4" />
                </Field>
              </div>

              <Field label="Phone" required>
                <Input size="lg" type="text" value={form.phone} onChange={set('phone')} placeholder="+91 20 1234 5678" />
              </Field>

              {/* The review-to-follower ratio is the whole thesis of the product and
                  there is no legal API for follower counts, so this is where it comes
                  from. When the auditor already found their handle on their own site,
                  it is one click away. */}
              <Field
                label="Instagram followers"
                aside={
                  lead.ig_handle ? (
                    <a className={LINK} href={'https://instagram.com/' + lead.ig_handle} target="_blank" rel="noreferrer">
                      open @{lead.ig_handle} <Icon icon={ExternalLink} />
                    </a>
                  ) : (
                    <a className={LINK} href={search(lead.name + ' ' + (lead.locality || '') + ' instagram')} target="_blank" rel="noreferrer">
                      find their account <Icon icon={ExternalLink} />
                    </a>
                  )
                }
              >
                <Input
                  size="lg"
                  numeric
                  type="number"
                  aria-label="Instagram followers"
                  value={form.ig_followers}
                  onChange={set('ig_followers')}
                  placeholder={lead.review_count ? 'compare against ' + lead.review_count + ' reviews' : 'optional'}
                />
              </Field>

              {/* OpenStreetMap records a website for about 8% of businesses, so most
                  leads arrive with this genuinely unknown rather than absent. */}
              <Field
                label="Website"
                aside={
                  <a className={LINK} href={search(lead.name + ' ' + (lead.locality || '') + ' official site')} target="_blank" rel="noreferrer">
                    search for it <Icon icon={ExternalLink} />
                  </a>
                }
              >
                <Input
                  size="lg"
                  type="text"
                  aria-label="Website"
                  value={form.website}
                  onChange={(e) => {
                    setForm({ ...form, website: e.target.value });
                    setNoWebsite(false);
                  }}
                  placeholder={lead.website_status === 'unknown' ? 'not checked yet' : 'https://...'}
                  disabled={noWebsite}
                />
                <Checkbox
                  className="mt-2"
                  checked={noWebsite}
                  onChange={(e) => {
                    setNoWebsite(e.target.checked);
                    if (e.target.checked) setForm({ ...form, website: '' });
                  }}
                  label="I checked - they genuinely have no website"
                />
              </Field>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button size="lg" variant="primary" onClick={save} loading={busy} disabled={busy || !form.phone}>
                  {busy ? 'Saving' : 'Verify and next'} <Kbd inverse>Enter</Kbd>
                </Button>
                <Button size="lg" onClick={skip} disabled={busy}>
                  Skip
                  <span className="inline-flex gap-1">
                    <Kbd>Alt</Kbd>
                    <Kbd>S</Kbd>
                  </span>
                </Button>
                <span className="flex-1" />
                <Button size="lg" variant="danger" onClick={reject} disabled={busy}>
                  Not real
                  <span className="inline-flex gap-1">
                    <Kbd>Alt</Kbd>
                    <Kbd>X</Kbd>
                  </span>
                </Button>
              </div>

              <Callout tone="info">
                Reviews drive the demand score. Reviews <em>divided by</em> followers is the signal that finds the best deals - lots of real
                customers, almost no audience. Filling in both is what separates a good lead from an average one.
              </Callout>

              {touched > 0 && i + 1 >= queue.length ? (
                <Callout tone="good">That is the end of this batch. Load more from the queue to keep going.</Callout>
              ) : null}
            </div>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
