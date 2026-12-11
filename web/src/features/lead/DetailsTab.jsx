import React, { useState } from 'react';
import { CircleCheck, CircleHelp, CircleX, ExternalLink, RefreshCw } from 'lucide-react';
import api from '../../api.js';
import { shortDate } from '../../lib/format.js';
import { Icon } from '../../ui/Icon.jsx';
import { Button } from '../../ui/Button.jsx';
import { Field, Input } from '../../ui/Field.jsx';
import { Select } from '../../ui/Select.jsx';
import { Callout, Card, KV, KVRow } from '../../ui/Surface.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { BlockTitle, Point } from './ai.jsx';

const LINK = 'text-accent-fg underline-offset-2 hover:underline';
const YES_NO = [
  { value: '', label: 'Not checked' },
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

/** Names of the things an audit found switched on, or "none". */
function present(obj, labels) {
  return labels.filter(([k]) => obj && obj[k]).map(([, label]) => label).join(', ') || 'none';
}

/** A checked fact: yes, no, or nobody has looked - three different things, never two. */
function Status({ value, yes = 'yes', no = 'no', unknown = 'not checked', goodWhen = true }) {
  if (value === true || value === false) {
    const good = value === goodWhen;
    return (
      <span className="inline-flex items-center gap-1.5">
        <Icon icon={good ? CircleCheck : CircleX} className={good ? 'text-good-fg' : 'text-bad-fg'} />
        {value ? yes : no}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-muted">
      <Icon icon={CircleHelp} className="text-faint" />
      {unknown}
    </span>
  );
}

/**
 * Everything the auditor read off their site. Each line is something a rep can
 * check on their own phone before saying it out loud.
 */
function AuditCard({ lead, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const a = lead.website_audit || {};
  const psi = a.psi;
  const socials = Object.entries(a.socials || {}).filter(([k]) => k !== 'host');
  const onSite = a.contact
    ? [...(a.contact.phones || []), a.contact.whatsapp ? 'WhatsApp ' + a.contact.whatsapp : null, ...(a.contact.emails || [])].filter(Boolean)
    : [];

  return (
    <Card className="p-4">
      <BlockTitle
        aside={
          lead.website ? (
            <Button
              size="sm"
              variant="ghost"
              icon={RefreshCw}
              loading={busy}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api.auditLead(lead.id, true);
                  toast.success('Re-audited.');
                  await onChanged();
                } catch (e) {
                  toast.error(e);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Auditing' : 'Re-audit with PageSpeed'}
            </Button>
          ) : null
        }
      >
        Website audit
      </BlockTitle>
      <KV>
        <KVRow label="Status">
          {lead.website_status}
          {a.error ? ' - ' + a.error : ''}
        </KVRow>
        {a.finalUrl ? (
          <KVRow label="Checked">
            <a href={a.finalUrl} target="_blank" rel="noreferrer" className={LINK}>
              {a.finalUrl}
            </a>
            {a.checkedAt ? ' · ' + shortDate(a.checkedAt) : ''}
          </KVRow>
        ) : null}
        {a.builder ? <KVRow label="Built with">{a.builder}</KVRow> : null}
        {a.agencyCredit ? <KVRow label="Footer credits">{a.agencyCredit}</KVRow> : null}
        <KVRow label="HTTPS">
          {a.tls && a.tls.valid === false ? (
            <span className="inline-flex items-center gap-1.5">
              <Icon icon={CircleX} className="text-bad-fg" />
              certificate problem ({a.tls.error})
            </span>
          ) : (
            <Status value={lead.has_https} />
          )}
        </KVRow>
        <KVRow label="Mobile ready">
          <Status value={lead.mobile_friendly} />
        </KVRow>
        {psi ? (
          <KVRow label="Google PageSpeed">
            <span className="tabular">
              performance {psi.performance ?? '?'} · SEO {psi.seo ?? '?'}
              {psi.lcpMs ? ' · loads in ' + (psi.lcpMs / 1000).toFixed(1) + 's on a phone' : ''}
            </span>
          </KVRow>
        ) : null}
        {!psi && lead.psi_mobile != null ? (
          <KVRow label="Mobile PageSpeed">
            <span className="tabular">{lead.psi_mobile}</span>
          </KVRow>
        ) : null}
        {a.tracking ? (
          <KVRow label="Measurement">
            {present(a.tracking, [
              ['ga4', 'Google Analytics 4'], ['gtm', 'Tag Manager'], ['otherAnalytics', 'analytics'],
              ['universalAnalytics', 'dead Universal Analytics'], ['metaPixel', 'Meta pixel'], ['googleAds', 'Google Ads tag'],
              ['linkedinInsight', 'LinkedIn tag'], ['clarity', 'Clarity'], ['hotjar', 'Hotjar'],
            ])}
          </KVRow>
        ) : null}
        {a.conversion ? (
          <KVRow label="Ways to enquire">
            {present(a.conversion, [
              ['whatsapp', 'WhatsApp'], ['clickToCall', 'click-to-call'], ['contactForm', 'form'],
              ['booking', 'booking'], ['liveChat', 'chat'], ['ecommerce', 'online shop'],
            ])}
          </KVRow>
        ) : null}
        {a.seo ? (
          <KVRow label="Search basics">
            {[
              a.seo.noindex ? 'HIDDEN from Google (noindex)' : null,
              a.metaDescription ? 'meta description' : 'no meta description',
              a.seo.localSchema ? 'local business schema' : 'no local business schema',
              a.seo.openGraph ? 'share previews' : 'no share previews',
            ]
              .filter(Boolean)
              .join(', ')}
          </KVRow>
        ) : null}
        {a.copyrightYear ? <KVRow label="Copyright">{a.copyrightYear}</KVRow> : null}
        {onSite.length > 0 ? <KVRow label="On their site">{onSite.join(' · ')}</KVRow> : null}
        {socials.length > 0 ? <KVRow label="Social links">{socials.map(([k, v]) => k + ': ' + v).join(' · ')}</KVRow> : null}
      </KV>
      {(a.signals || []).length > 0 ? (
        <ul className="mt-3 flex flex-col gap-1 border-t border-line pt-3">
          {a.signals.map((s, i) => (
            <Point key={i}>{s}</Point>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/** Where each social number came from - a search result is not Instagram's own word. */
const SOCIAL_SOURCE = {
  gemini_search_grounding: 'a Google search result - check before quoting it',
  openai_web_search: 'a web search result - check before quoting it',
  human: 'checked by a person',
};

/**
 * The manual route to Instagram numbers, and the dependable one without Meta's
 * API: Google shows "1,234 Followers, 56 Following, 78 Posts" under every
 * profile with no login. Copy that line, paste it here, done.
 */
function InstagramPaste({ lead, onChanged }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [lastPost, setLastPost] = useState('');
  const [busy, setBusy] = useState(false);
  const links = lead.links || {};

  const save = async () => {
    setBusy(true);
    try {
      await api.recordInstagram(lead.id, { text: text.trim() || undefined, lastPostAt: lastPost || undefined });
      toast.success('Instagram saved and rescored.');
      setText('');
      setLastPost('');
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Read the numbers yourself:</span>
        {links.instagram_google ? (
          <Button size="sm" href={links.instagram_google} target="_blank" rel="noreferrer" iconRight={ExternalLink}>
            Find on Google
          </Button>
        ) : null}
        {links.instagram_profile ? (
          <Button size="sm" variant="ghost" href={links.instagram_profile} target="_blank" rel="noreferrer" iconRight={ExternalLink}>
            Open profile
          </Button>
        ) : null}
      </div>
      <Field label="Paste the Instagram line from Google">
        <Input
          type="text"
          placeholder="1,234 Followers, 56 Following, 78 Posts - See Instagram photos and videos from ... (@handle)"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Last post date, if you looked" className="w-52">
          <Input type="date" value={lastPost} onChange={(e) => setLastPost(e.target.value)} />
        </Field>
        <Button size="md" variant="primary" loading={busy} disabled={busy || (!text.trim() && !lastPost)} onClick={save}>
          {busy ? 'Saving' : 'Save Instagram'}
        </Button>
      </div>
    </div>
  );
}

/** What is known about their social accounts, and the quick way to fill the rest in. */
function SocialCard({ lead, onChanged }) {
  const social = lead.social_audit || {};
  const ig = social.instagram;
  const fb = social.facebook;
  const li = social.linkedin;
  const handle = ig && (ig.username || ig.handle);
  return (
    <Card className="p-4">
      <BlockTitle>Social media</BlockTitle>
      {ig && ig.found ? (
        <KV>
          <KVRow label="Instagram">
            <a href={'https://www.instagram.com/' + encodeURIComponent(handle) + '/'} target="_blank" rel="noreferrer" className={LINK}>
              @{handle}
            </a>
            {ig.name ? ' · ' + ig.name : ''}
          </KVRow>
          <KVRow label="Followers">
            <span className="tabular">{ig.followers != null ? Number(ig.followers).toLocaleString() : 'not read yet'}</span>
          </KVRow>
          {ig.mediaCount != null ? (
            <KVRow label="Posts">
              <span className="tabular">
                {ig.mediaCount}
                {ig.postsLast30d != null ? ' · ' + ig.postsLast30d + ' in the last 30 days' : ''}
              </span>
            </KVRow>
          ) : null}
          {ig.lastPostAt ? <KVRow label="Last post">{shortDate(ig.lastPostAt)}</KVRow> : null}
          {ig.engagementRate != null ? (
            <KVRow label="Engagement">
              <span className="tabular">{(ig.engagementRate * 100).toFixed(2)}%</span> of followers per post
            </KVRow>
          ) : null}
          <KVRow label="Source">
            {SOCIAL_SOURCE[ig.source] || "Instagram's own API"}
            {ig.checkedAt ? ', ' + shortDate(ig.checkedAt) : ''}
          </KVRow>
        </KV>
      ) : (
        <p className="text-sm text-muted">
          {ig
            ? 'Instagram: ' + (ig.reason || 'not found') + '.'
            : lead.ig_handle
              ? '@' + lead.ig_handle + ' - numbers not read yet.'
              : 'No Instagram account on file yet.'}
        </p>
      )}
      {fb && fb.found ? (
        <KV className="mt-3 border-t border-line pt-3">
          <KVRow label="Facebook">
            {fb.url ? (
              <a href={fb.url} target="_blank" rel="noreferrer" className={LINK}>
                {fb.name || 'Facebook page'}
              </a>
            ) : (
              fb.name || 'Found'
            )}
          </KVRow>
          {fb.followers != null ? (
            <KVRow label="Followers">
              <span className="tabular">{Number(fb.followers).toLocaleString()}</span>
            </KVRow>
          ) : null}
        </KV>
      ) : null}
      {li && li.found ? (
        <KV className="mt-3 border-t border-line pt-3">
          <KVRow label="LinkedIn">
            {li.url ? (
              <a href={li.url} target="_blank" rel="noreferrer" className={LINK}>
                Company page
              </a>
            ) : (
              'Found'
            )}
          </KVRow>
          {li.followers != null ? (
            <KVRow label="Followers">
              <span className="tabular">{Number(li.followers).toLocaleString()}</span>
            </KVRow>
          ) : null}
        </KV>
      ) : null}
      <InstagramPaste lead={lead} onChanged={onChanged} />
    </Card>
  );
}

/**
 * The facts on file, editable. Anything typed here beats anything fetched, and
 * the score updates the moment it is saved. A blank field clears the value.
 */
export default function DetailsTab({ lead, onChanged }) {
  const toast = useToast();
  const [form, setForm] = useState({
    phone: lead.phone || '', email: lead.email || '', website: lead.website || '',
    ig_handle: lead.ig_handle || '', ig_followers: lead.ig_followers ?? '',
    li_followers: lead.li_followers ?? '', review_count: lead.review_count ?? '',
    rating: lead.rating ?? '', years_in_business: lead.years_in_business ?? '',
    locations_count: lead.locations_count ?? '',
    runs_ads: lead.runs_ads === null || lead.runs_ads === undefined ? '' : String(lead.runs_ads),
    agency_managed: lead.agency_managed === null || lead.agency_managed === undefined ? '' : String(lead.agency_managed),
  });
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setValue = (k) => (v) => setForm({ ...form, [k]: v });

  const save = async () => {
    setBusy(true);
    try {
      const patch = {};
      for (const [k, v] of Object.entries(form)) {
        if (v === '') { patch[k] = null; continue; }
        if (['ig_followers', 'li_followers', 'review_count', 'years_in_business', 'locations_count'].includes(k)) patch[k] = Number(v);
        else if (['runs_ads', 'agency_managed'].includes(k)) patch[k] = v === 'true';
        else if (k === 'rating') patch[k] = Number(v);
        else patch[k] = v;
      }
      await api.patchLead(lead.id, patch);
      toast.success('Saved and rescored.');
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const links = lead.links || {};
  const research = [
    [links.instagram_search, 'Instagram'],
    [links.linkedin_search, 'LinkedIn'],
    [links.meta_ad_library, 'Meta ads'],
    [links.google_ads_transparency, 'Google ads'],
    [lead.maps_url, 'Maps'],
  ].filter(([href]) => href);

  return (
    <div className="flex flex-col gap-4">
      <Callout tone="info">
        Instagram numbers come from Instagram's own API when it is set up; otherwise paste the line Google shows under their profile (Social
        media, below). LinkedIn followers and whether they run ads have no API for this, so they are the ten-minute audit a rep does before
        calling. Anything you type here beats anything fetched, and the score updates the moment you save.
      </Callout>

      {research.length > 0 ? (
        <Card className="p-4">
          <BlockTitle>Open these, then fill in below</BlockTitle>
          <div className="flex flex-wrap gap-2">
            {research.map(([href, label]) => (
              <Button key={label} size="sm" href={href} target="_blank" rel="noreferrer" iconRight={ExternalLink}>
                {label}
              </Button>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-5 p-4">
        <section>
          <BlockTitle>Contact</BlockTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone">
              <Input type="text" value={form.phone} onChange={set('phone')} />
            </Field>
            <Field label="Email">
              <Input type="text" value={form.email} onChange={set('email')} />
            </Field>
            <Field label="Website" className="col-span-2">
              <Input type="text" value={form.website} onChange={set('website')} />
            </Field>
          </div>
        </section>
        <section>
          <BlockTitle>Reputation</BlockTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Reviews">
              <Input type="number" numeric value={form.review_count} onChange={set('review_count')} />
            </Field>
            <Field label="Rating">
              <Input type="number" numeric step="0.1" value={form.rating} onChange={set('rating')} />
            </Field>
          </div>
        </section>
        <section>
          <BlockTitle>Audience</BlockTitle>
          <div className="grid grid-cols-3 gap-3">
            <Field label="IG handle">
              <Input type="text" value={form.ig_handle} onChange={set('ig_handle')} />
            </Field>
            <Field label="IG followers">
              <Input type="number" numeric value={form.ig_followers} onChange={set('ig_followers')} />
            </Field>
            <Field label="LinkedIn followers">
              <Input type="number" numeric value={form.li_followers} onChange={set('li_followers')} />
            </Field>
          </div>
        </section>
        <section>
          <BlockTitle>Business</BlockTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Years in business">
              <Input type="number" numeric value={form.years_in_business} onChange={set('years_in_business')} />
            </Field>
            <Field label="Locations">
              <Input type="number" numeric value={form.locations_count} onChange={set('locations_count')} />
            </Field>
            <Field label="Running ads?">
              <Select aria-label="Running ads?" value={form.runs_ads} onChange={setValue('runs_ads')} options={YES_NO} />
            </Field>
            <Field label="Already has an agency?">
              <Select aria-label="Already has an agency?" value={form.agency_managed} onChange={setValue('agency_managed')} options={YES_NO} />
            </Field>
          </div>
        </section>
        <div>
          <Button variant="primary" onClick={save} loading={busy} disabled={busy}>
            {busy ? 'Saving' : 'Save and rescore'}
          </Button>
        </div>
      </Card>

      {lead.website_audit ? <AuditCard lead={lead} onChanged={onChanged} /> : null}
      <SocialCard lead={lead} onChanged={onChanged} />

      {lead.source_url ? (
        <Card className="p-4">
          <BlockTitle>Where this came from</BlockTitle>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-sm bg-wash p-3 font-mono text-xs leading-relaxed text-muted">
            {JSON.stringify(lead.source_url, null, 1)}
          </pre>
          <p className="mt-2 text-xs leading-snug text-muted">
            Kept per field. This is the paper trail if anyone ever asks where a contact detail came from.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
