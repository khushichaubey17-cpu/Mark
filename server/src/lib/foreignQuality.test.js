import test from 'node:test';
import assert from 'node:assert/strict';
import { exclusionFor, isOn, isUiTextName, scoreForeignAccount, staleDays } from './foreignQuality.js';

test('website buttons are not people; real names with look-alike words are', () => {
  for (const n of ['Play Video', 'Read More', 'Book Now', 'Contact Us', 'Meet Our Team', 'Get Directions']) assert.equal(isUiTextName(n), true, n);
  for (const n of ['Kyleen Chen', 'Sarah Read', 'Thomas More', 'Book Keeper', '', null]) assert.equal(isUiTextName(n), false, String(n));
});

test('public bodies are excluded by domain ending and by name', () => {
  assert.equal(exclusionFor({ domain: 'leedsth.nhs.uk', name: 'Leeds Dental Institute' }).code, 'public_body');
  assert.equal(exclusionFor({ domain: 'www.austintexas.gov' }).code, 'public_body');
  assert.equal(exclusionFor({ domain: 'leeds.ac.uk' }).code, 'public_body');
  assert.equal(exclusionFor({ domain: 'example.com', name: 'Leeds City Council Dental Service' }).code, 'public_body');
  assert.equal(exclusionFor({ domain: 'governmentdental.co' }), null, 'a label boundary, not a substring');
});

test('chains and listing pages are excluded; independents are not', () => {
  assert.equal(exclusionFor({ domain: 'aspendental.com' }).code, 'chain');
  assert.equal(exclusionFor({ domain: 'locations.mydentist.co.uk' }).code, 'chain');
  assert.equal(exclusionFor({ domain: 'smithlaw.com', name: 'Keller Williams Realty Austin' }).code, 'chain');
  assert.equal(exclusionFor({ domain: 'yelp.com' }).code, 'directory');
  assert.equal(exclusionFor({ domain: 'hebdenbridgedentalcare.co.uk', name: 'Hebden Bridge Dental Care' }), null);
  assert.equal(exclusionFor({ domain: 'hiltonheaddental.com', name: 'Hilton Head Family Dental' }), null, 'a place name is not the hotel chain');
  assert.equal(exclusionFor({ domain: 'hilton.com', name: 'Hilton London' }).code, 'chain');
  assert.match(exclusionFor({ domain: 'leedsth.nhs.uk' }).reason, /nhs\.uk/);
});

test('a reachable owner with visible gaps and ad spend scores high, with reasons', () => {
  const s = scoreForeignAccount({
    signals: [{ code: 'NO_ONLINE_BOOKING' }, { code: 'UNCLAIMED_LISTING' }, { code: 'RUNNING_GOOGLE_ADS' },
      { code: 'SITE_PAGE_COUNT', value: 5 }, { code: 'REVIEW_COUNT', value: 240 }, { code: 'LIKELY_OWNER' }],
    contacts: [{ first_name: 'Dana', title: 'Owner', email_status: 'verified', outbox: { by_status: {} } }],
  });
  assert.equal(s.reach, 35);
  assert.equal(s.need, 27);
  assert.equal(s.intent, 13);
  assert.equal(s.total, 75);
  assert.deepEqual(s.why.slice(0, 2), ['Verified email', 'No online booking']);
});

test('an agency already on the site and no address keep it low', () => {
  const s = scoreForeignAccount({ signals: [{ code: 'INCUMBENT_AGENCY' }, { code: 'BLOG_STALE' }], contacts: [] });
  assert.equal(s.reach, 0);
  assert.equal(s.need, 0, 'floored at zero');
  assert.deepEqual(s.against, ['Has an agency']);
  assert.equal(s.total, 0);
});

test('real Sellbird values: a checked "no" never scores, stale content goes by its date', () => {
  const now = Date.parse('2026-11-13T00:00:00Z');
  const s = scoreForeignAccount({
    signals: [
      { code: 'RUNNING_GOOGLE_ADS', value: 0 }, { code: 'NO_SCHEMA_MARKUP', value: 0 },
      { code: 'NO_ONLINE_BOOKING', value: 1 }, { code: 'RUNNING_META_ADS', value: 1 },
      { code: 'BLOG_STALE', value: 'newest content 2025-10-16' }, { code: 'HIRING_ROLE', value: 'Practice Manager Roles' },
    ],
    contacts: [],
  }, { now });
  assert.deepEqual(s.why, ['No online booking', 'Hiring', 'Runs Meta ads', 'Stale content']);
  assert.equal(s.need, 17);
  const fresh = scoreForeignAccount({ signals: [{ code: 'BLOG_STALE', value: 'newest content 2026-11-12' }], contacts: [] }, { now });
  assert.equal(fresh.need, 0, 'content from yesterday is not stale');
  assert.equal(isOn({ code: 'X', value: '' }), false);
  assert.equal(isOn({ code: 'X' }), true);
  assert.equal(staleDays({ value: 'newest content 2026-11-03' }, now), 10);
});

test('replies move intent; parts are capped so the total stays within 100', () => {
  const everything = scoreForeignAccount({
    signals: Object.keys({ NO_ONLINE_BOOKING: 1, UNCLAIMED_LISTING: 1, NO_SCHEMA_MARKUP: 1, BLOG_STALE: 1, BLOCKS_AI_CRAWLERS: 1,
      RUNNING_GOOGLE_ADS: 1, RUNNING_META_ADS: 1, HIRING_ROLE: 1, FUNDING_ROUND: 1, LIKELY_OWNER: 1 }).map((code) => ({ code }))
      .concat([{ code: 'REVIEW_RATING', value: 3.2 }, { code: 'MAPS_RANK', value: 9 }]),
    contacts: [{ first_name: 'A', title: 'Owner', email_status: 'verified', outbox: { by_status: { sent: 1 } },
      conversation: { intent: 'interested', updated_at: '2026-11-12' } }],
  });
  assert.equal(everything.total, 100);
  const asked = scoreForeignAccount({ contacts: [{ email_status: 'risky', conversation: { intent: 'question' }, outbox: { by_status: { sent: 1 } } }] });
  assert.equal(asked.intent, 18);
  assert.equal(asked.reach, 12);
  const emailed = scoreForeignAccount({ contacts: [{ email_status: 'risky', outbox: { by_status: { sent: 2 } } }] });
  assert.equal(emailed.intent, 6);
});
