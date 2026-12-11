import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writePitch } from './prospector.js';

const row = {
  website_host: 'acmeroofing.com',
  company: 'Acme Roofing',
  industry: 'Real Estate & Construction',
  city: 'Austin',
  state: 'TX',
  findings: [{ key: 'mobile', points: 12, line: 'The site does not adapt to phones, so mobile visitors get a shrunken desktop page' }],
  decision_maker: { primary: { first_name: 'cy', title: 'Owner', email: 'cy@acmeroofing.com' } },
};
const env = { OUTREACH_COMPANY_NAME: 'Tanz Corp', OUTREACH_FROM_NAME: 'Rohan' };

test('the model writes the pitch from the findings it is given', async () => {
  let prompt = null;
  const pitch = await writePitch(row, {
    env,
    generate: async (args) => {
      prompt = args;
      return { data: { subject: 'Your site on phones', body: 'Hi Cy,\nI opened {{link}} on my phone...\nRohan' }, model: 'm', fallback: false };
    },
  });
  assert.match(prompt.user, /does not adapt to phones/);
  assert.match(prompt.user, /Recipient first name: Cy/);
  assert.match(prompt.system, /Never invent/);
  assert.equal(pitch.fallback, false);
  assert.match(pitch.body, /I opened your website/);
});

test('a failed or leaky model answer falls back to the template', async () => {
  const failed = await writePitch(row, { env, generate: async ({ fallback }) => ({ data: fallback(), fallback: true, reason: 'HTTP 401' }) });
  assert.equal(failed.fallback, true);
  assert.equal(failed.reason, 'HTTP 401');
  assert.match(failed.body, /^Hi Cy,/);
  const leaky = await writePitch(row, { env, generate: async () => ({ data: { subject: 'Hi', body: 'Call me on {{phone}}' }, fallback: false }) });
  assert.equal(leaky.fallback, true);
});
