import nodemailer from 'nodemailer';
import { HttpError } from './util.js';

/**
 * Outbound email over SMTP.
 *
 * Configured with the same SMTP_* variables as the Dudestrap API, so one
 * mailbox can serve both. SMTP_STARTTLS=false means implicit TLS, which is
 * what port 465 expects; left unset it follows the port. TLS is never
 * optional: SMTP AUTH sends the password.
 */

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v ?? '').trim());
const EMAIL = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;

export function smtpConfig(env = process.env) {
  const port = Number(env.SMTP_PORT || 587);
  const starttlsSet = env.SMTP_STARTTLS !== undefined && String(env.SMTP_STARTTLS).trim() !== '';
  const username = String(env.SMTP_USERNAME || '').trim();
  return {
    enabled: truthy(env.SMTP_ENABLED),
    host: String(env.SMTP_HOST || '').trim(),
    port,
    startTLS: starttlsSet ? truthy(env.SMTP_STARTTLS) : port !== 465,
    username,
    password: String(env.SMTP_PASSWORD || ''),
    fromAddress: String(env.SMTP_FROM_ADDRESS || username).trim(),
    fromName: String(env.OUTREACH_FROM_NAME || env.SMTP_FROM_NAME || '').trim(),
  };
}

/** What the UI may show. Never the password. */
export function mailerStatus(env = process.env) {
  const c = smtpConfig(env);
  const configured = Boolean(c.host && EMAIL.test(c.fromAddress));
  return {
    enabled: c.enabled,
    configured,
    ready: c.enabled && configured,
    host: c.host || null,
    port: c.port,
    tls: c.startTLS ? 'starttls' : 'implicit',
    from: c.fromAddress || null,
    fromName: c.fromName || null,
  };
}

let createTransport = (options) => nodemailer.createTransport(options);

/** Tests swap the transport; production never calls this. */
export function setTransportFactory(factory) {
  const previous = createTransport;
  createTransport = factory || ((options) => nodemailer.createTransport(options));
  return previous;
}

function transportFor(c) {
  return createTransport({
    host: c.host,
    port: c.port,
    secure: !c.startTLS,
    requireTLS: c.startTLS,
    auth: c.username ? { user: c.username, pass: c.password } : undefined,
    tls: { minVersion: 'TLSv1.2', servername: c.host },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
}

function ready(env) {
  const c = smtpConfig(env);
  const status = mailerStatus(env);
  if (!status.ready) {
    throw new HttpError(503, 'Email sending is not set up. Set SMTP_ENABLED, SMTP_HOST, SMTP_USERNAME, SMTP_PASSWORD and SMTP_FROM_ADDRESS.');
  }
  return c;
}

/** Why the server said no, in words a salesperson can act on. */
function explain(err) {
  const code = err?.responseCode;
  if (err?.code === 'EAUTH' || code === 535) return 'The mail server refused the sign-in. Check SMTP_USERNAME and SMTP_PASSWORD (Zoho needs an app password when 2FA is on).';
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(err?.code)) return 'Could not reach the mail server (' + (err.code) + '). Check SMTP_HOST and SMTP_PORT.';
  if (code === 550 || code === 553 || code === 554) return 'The mail server rejected the message: ' + String(err.response || err.message).slice(0, 200);
  return 'Sending failed: ' + String(err?.message || err).slice(0, 200);
}

export async function verifyMailer(env = process.env) {
  const c = ready(env);
  try {
    await transportFor(c).verify();
    return { ok: true, ...mailerStatus(env) };
  } catch (err) {
    throw new HttpError(502, explain(err));
  }
}

/**
 * Sends one plain-text email. Plain text on purpose: cold email with HTML
 * reads as marketing and lands in Promotions or spam.
 */
export async function sendMail({ to, subject, text, headers = {}, replyTo } = {}, env = process.env) {
  const c = ready(env);
  const recipient = String(to || '').trim().toLowerCase();
  if (!EMAIL.test(recipient)) throw new HttpError(400, `"${to}" is not an email address.`);
  if (!String(subject || '').trim()) throw new HttpError(400, 'A subject is required.');
  if (!String(text || '').trim()) throw new HttpError(400, 'A message body is required.');

  try {
    const info = await transportFor(c).sendMail({
      from: c.fromName ? { name: c.fromName, address: c.fromAddress } : c.fromAddress,
      to: recipient,
      subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
      text,
      headers,
      replyTo: replyTo || undefined,
    });
    if (info?.rejected?.length) throw Object.assign(new Error('Recipient rejected'), { responseCode: 550, response: info.response });
    return { messageId: info?.messageId || null, response: info?.response || null };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, explain(err));
  }
}
