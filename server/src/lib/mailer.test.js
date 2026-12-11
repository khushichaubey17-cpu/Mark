import test from 'node:test';
import assert from 'node:assert/strict';
import { mailerStatus, sendMail, setTransportFactory, smtpConfig, verifyMailer } from './mailer.js';

const ZOHO = {
  SMTP_ENABLED: 'true', SMTP_HOST: 'smtppro.zoho.in', SMTP_PORT: '465', SMTP_STARTTLS: 'false',
  SMTP_USERNAME: 'sales@tanzcorp.test', SMTP_PASSWORD: 'app-password', SMTP_FROM_ADDRESS: 'sales@tanzcorp.test',
  SMTP_FROM_NAME: 'Dudestrap', OUTREACH_FROM_NAME: 'Rohan at Tanz Corp',
};

function fakeTransport(behaviour = {}) {
  const sent = [];
  const options = [];
  const factory = (opts) => {
    options.push(opts);
    return {
      verify: async () => { if (behaviour.verifyError) throw behaviour.verifyError; return true; },
      sendMail: async (mail) => {
        if (behaviour.sendError) throw behaviour.sendError;
        sent.push(mail);
        return { messageId: '<abc@tanzcorp.test>', response: '250 OK', accepted: [mail.to], rejected: behaviour.rejected || [] };
      },
    };
  };
  return { factory, sent, options };
}

test('Dudestrap SMTP settings: port 465 with SMTP_STARTTLS=false is implicit TLS', () => {
  const c = smtpConfig(ZOHO);
  assert.equal(c.startTLS, false);
  assert.equal(c.fromName, 'Rohan at Tanz Corp', 'outreach name wins over the Dudestrap OTP name');
  assert.equal(smtpConfig({ SMTP_PORT: '587' }).startTLS, true, 'unset STARTTLS follows the port');
  assert.equal(smtpConfig({ SMTP_PORT: '465' }).startTLS, false);
});

test('status never carries the password', () => {
  const status = mailerStatus(ZOHO);
  assert.equal(status.ready, true);
  assert.equal(status.tls, 'implicit');
  assert.equal(JSON.stringify(status).includes('app-password'), false);
  assert.equal(mailerStatus({ ...ZOHO, SMTP_ENABLED: 'false' }).ready, false);
  assert.equal(mailerStatus({ ...ZOHO, SMTP_FROM_ADDRESS: 'nope', SMTP_USERNAME: '' }).ready, false);
});

test('sends plain text with TLS, the outreach name and custom headers', async () => {
  const t = fakeTransport();
  const restore = setTransportFactory(t.factory);
  try {
    const result = await sendMail({
      to: ' Jane@Acme.test ', subject: 'Hello\r\nBcc: evil@x.test', text: 'Hi Jane',
      headers: { 'List-Unsubscribe': '<mailto:sales@tanzcorp.test?subject=unsubscribe>' },
    }, ZOHO);
    assert.equal(result.messageId, '<abc@tanzcorp.test>');
    const [mail] = t.sent;
    assert.equal(mail.to, 'jane@acme.test');
    assert.equal(mail.subject, 'Hello Bcc: evil@x.test', 'no header injection through the subject');
    assert.deepEqual(mail.from, { name: 'Rohan at Tanz Corp', address: 'sales@tanzcorp.test' });
    assert.equal(mail.headers['List-Unsubscribe'], '<mailto:sales@tanzcorp.test?subject=unsubscribe>');
    assert.equal(mail.html, undefined, 'plain text only');
    const [opts] = t.options;
    assert.equal(opts.secure, true);
    assert.equal(opts.port, 465);
    assert.equal(opts.tls.minVersion, 'TLSv1.2');
    assert.deepEqual(opts.auth, { user: 'sales@tanzcorp.test', pass: 'app-password' });
  } finally {
    setTransportFactory(restore);
  }
});

test('refuses bad input and unconfigured SMTP before touching the network', async () => {
  const t = fakeTransport();
  const restore = setTransportFactory(t.factory);
  try {
    await assert.rejects(sendMail({ to: 'x', subject: 's', text: 't' }, ZOHO), (e) => e.status === 400);
    await assert.rejects(sendMail({ to: 'a@b.test', subject: '', text: 't' }, ZOHO), (e) => e.status === 400);
    await assert.rejects(sendMail({ to: 'a@b.test', subject: 's', text: 't' }, { ...ZOHO, SMTP_ENABLED: '' }), (e) => e.status === 503);
    assert.equal(t.sent.length, 0);
  } finally {
    setTransportFactory(restore);
  }
});

test('mail server failures come back in plain words', async () => {
  const auth = fakeTransport({ verifyError: Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 }) });
  let restore = setTransportFactory(auth.factory);
  try {
    await assert.rejects(verifyMailer(ZOHO), (e) => e.status === 502 && /refused the sign-in/.test(e.message));
  } finally {
    setTransportFactory(restore);
  }
  const rejected = fakeTransport({ rejected: ['jane@acme.test'] });
  restore = setTransportFactory(rejected.factory);
  try {
    await assert.rejects(sendMail({ to: 'jane@acme.test', subject: 's', text: 't' }, ZOHO), (e) => e.status === 502 && /rejected/.test(e.message));
  } finally {
    setTransportFactory(restore);
  }
});
