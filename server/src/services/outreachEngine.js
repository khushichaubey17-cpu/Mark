import knex from '../db/knex.js';
import { uid, HttpError } from '../lib/util.js';
import { mailerStatus, sendMail, smtpConfig } from '../lib/mailer.js';
import { sendableGrade, verifierConfigured, verifyEmail } from '../lib/emailVerify.js';
import { normalizeDomain } from './leadGraph.js';

export function outreachDailyCap(env = process.env) {
  const cap = Number(env.OUTREACH_DAILY_CAP || 20);
  return Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 20;
}

export function generateOutreachCopy({ companyName = 'your team', contactName, observedPains = [], recommendedService = 'your project' } = {}) {
  const greeting = contactName ? `Hi ${contactName},` : `Hi ${companyName} team,`;
  const observation = observedPains[0] ? `I saw this requirement: ${observedPains[0]}` : `Are you considering external help with ${recommendedService}?`;
  const address = process.env.OUTREACH_POSTAL_ADDRESS?.trim();
  return { subject: `Regarding ${recommendedService}`, body: `${greeting}\n\n${observation}\n\nCould we discuss the scope, desired outcome and timeline to assess whether Oraik Systems LLP is a fit?\n\nBest,\nOraik Systems LLP${address ? '\n' + address : ''}\nTo opt out of future messages, reply unsubscribe.` };
}

export async function isTargetSuppressed(target, db = knex) {
  if (!target) return false;
  const norm = String(target).toLowerCase().trim();
  const domain = norm.includes('@') ? norm.split('@').pop() : normalizeDomain(norm);
  return !!await db('suppression').whereIn('normalized_target', [norm, domain].filter(Boolean)).first();
}

export async function addSuppression({ target, reason = 'opt_out', type = 'email' }) {
  if (typeof target !== 'string' || !target.trim() || target.length > 255) throw new HttpError(400, 'Enter a valid email or domain.');
  const norm = type === 'email' ? target.trim().toLowerCase() : normalizeDomain(target);
  if (!norm || (type === 'domain' && !norm.includes('.')) || (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm))) throw new HttpError(400, 'Enter a valid email or domain.');
  await knex.transaction(async trx => {
    await trx('suppression').insert({ id: uid('supp_'), normalized_target: norm, type, reason: String(reason).slice(0, 255), scope: 'global' }).onConflict('normalized_target').ignore();
    const accounts = type === 'domain' ? trx('accounts').where('domain', norm).select('id') : trx('contacts').where('work_email', norm).select('account_id');
    await trx('accounts').whereIn('id', accounts).update({ warmth_state: 'Suppressed', updated_at: trx.fn.now() });
    const contacts = trx('contacts').where(type === 'email' ? { work_email: norm } : {}).whereIn('account_id', trx('accounts').where('warmth_state', 'Suppressed').select('id')).select('id');
    await trx('contacts').whereIn('id', contacts).update({ do_not_contact: true });
    await trx('outreach').whereIn('account_id', trx('accounts').where('warmth_state', 'Suppressed').select('id')).whereIn('approval_state', ['draft', 'approved']).update({ approval_state: 'blocked', error: 'Suppressed', updated_at: trx.fn.now() });
  });
  return { suppressed: true, target: norm };
}

async function accountForTenant(id, tenantId, db = knex) {
  if (!tenantId) throw new HttpError(400, 'A tenant is required.');
  const account = await db('accounts').where({ id, tenant_id: tenantId }).first();
  if (!account) throw new HttpError(404, 'Account not found');
  if (account.warmth_state === 'Suppressed' || account.status !== 'active' || await isTargetSuppressed(account.domain, db)) throw new HttpError(409, 'Account cannot be contacted.');
  return account;
}

export async function createOutreachDraft({ accountId, tenantId, contactId = null, framework = 'explicit_request', customSubject, customBody }) {
  return knex.transaction(async trx => {
    await trx('accounts').where({ id: accountId, tenant_id: tenantId }).forUpdate().first();
    const account = await accountForTenant(accountId, tenantId, trx);
    if (!account.last_verified_at || Date.now() - new Date(account.last_verified_at).getTime() > 86400000) throw new HttpError(409, 'Refresh source verification before drafting outreach.');
    const linkedId = account.metadata?.foreign_deal_id;
    const existing = await trx('outreach').where({ account_id: accountId, tenant_id: tenantId, campaign_id: linkedId || null }).whereIn('approval_state', ['draft', 'approved']).orderBy('created_at', 'desc').first();
    if (existing) return existing;
    const contactQuery = trx('contacts').where({ account_id: accountId });
    if (contactId) contactQuery.where('id', contactId);
    const contact = await contactQuery.orderBy('created_at', 'desc').first();
    if (contactId && !contact) throw new HttpError(404, 'Contact does not belong to this account.');
    if (contact?.do_not_contact || await isTargetSuppressed(contact?.work_email, trx)) throw new HttpError(409, 'Contact is suppressed.');
    const strategy = linkedId ? await trx('foreign_deal_strategies as s').join('foreign_deals as d', 'd.id', 's.deal_id').where({ 'd.id': linkedId, 'd.tenant_id': tenantId }).select('s.*').first() : null;
    const generated = generateOutreachCopy({ companyName: account.canonical_name, contactName: contact?.name, observedPains: [account.why_now].filter(Boolean), recommendedService: account.recommended_service });
    const record = { id: uid('outr_'), tenant_id: tenantId, account_id: accountId, contact_id: contact?.id || null,
      campaign_id: linkedId || null, framework, subject: customSubject || generated.subject, body: customBody || strategy?.outreach_cold_email || generated.body,
      channel: contact?.work_email ? 'email' : 'manual', approval_state: 'draft', outcome: 'none' };
    if (!customBody && account.metadata?.assessment?.qualified && account.metadata.assessment.message) record.body = account.metadata.assessment.message;
    await trx('outreach').insert(record);
    return record;
  });
}

export async function approveOutreach(outreachId, { userId, tenantId } = {}) {
  const row = await knex('outreach').where({ id: outreachId, tenant_id: tenantId }).first();
  if (!row) throw new HttpError(404, 'Outreach record not found');
  await accountForTenant(row.account_id, tenantId);
  const contact = row.contact_id ? await knex('contacts').where({ id: row.contact_id, account_id: row.account_id }).first() : null;
  if (contact?.do_not_contact || await isTargetSuppressed(contact?.work_email)) throw new HttpError(409, 'Contact is suppressed.');
  if (!['draft', 'approved'].includes(row.approval_state)) throw new HttpError(409, 'This message cannot be approved.');
  await knex('outreach').where({ id: outreachId, tenant_id: tenantId, approval_state: 'draft' }).update({ approval_state: 'approved', approved_by: userId, approved_at: knex.fn.now(), updated_at: knex.fn.now() });
  return knex('outreach').where({ id: outreachId, tenant_id: tenantId }).first();
}

function parseMeta(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return {}; }
  }
  return value;
}

/** Sends counted against today's cap: since local midnight on the server. */
async function sentToday(tenantId) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const row = await knex('outreach')
    .where({ tenant_id: tenantId })
    .whereIn('approval_state', ['sent', 'sending'])
    .andWhere('sent_at', '>=', midnight)
    .count('* as n')
    .first();
  return Number(row?.n || 0);
}

/** Drafts written before the address was set get it, and the opt-out, at send time. */
function withPostalAddress(body, address) {
  let text = String(body || '');
  if (!text.includes(address)) text += '\n' + address;
  if (!/unsubscribe/i.test(text)) text += '\nTo opt out of future messages, reply unsubscribe.';
  return text;
}

/**
 * Sends an approved outreach message over SMTP (the Dudestrap mailbox).
 *
 * Every check runs before the row is claimed, and the claim is a conditional
 * update, so two clicks (or two servers) never send twice. A failed send goes
 * back to approved with the reason, ready to retry.
 */
export async function sendOutreach(outreachId, { tenantId, env = process.env } = {}) {
  const row = await knex('outreach').where({ id: outreachId, tenant_id: tenantId }).first();
  if (!row) throw new HttpError(404, 'Outreach record not found');
  if (row.approval_state === 'sent') {
    return { outreachId, sent: true, alreadySent: true, provider: row.provider || 'smtp', messageId: row.message_id || null };
  }
  const account = await accountForTenant(row.account_id, tenantId);
  if (row.approval_state !== 'approved') throw new HttpError(409, 'Human approval is required.');

  const contact = row.contact_id ? await knex('contacts').where({ id: row.contact_id, account_id: row.account_id }).first() : null;
  const to = String(contact?.work_email || '').trim().toLowerCase();
  if (!to) throw new HttpError(400, 'This message has no contact email to send to.');
  if (contact.do_not_contact || await isTargetSuppressed(to)) throw new HttpError(409, 'Contact is suppressed.');
  if (parseMeta(account.metadata).sellbird?.company_id) {
    throw new HttpError(409, 'Sellbird is emailing this company. Approve its emails in Sellbird so nobody is emailed twice.');
  }

  const address = String(env.OUTREACH_POSTAL_ADDRESS || '').trim();
  if (!address) throw new HttpError(503, 'Set OUTREACH_POSTAL_ADDRESS before sending: cold email must carry a real postal address.');
  if (!mailerStatus(env).ready) {
    throw new HttpError(503, 'Email sending is not set up. Set SMTP_ENABLED, SMTP_HOST, SMTP_USERNAME, SMTP_PASSWORD and SMTP_FROM_ADDRESS.');
  }
  const cap = outreachDailyCap(env);
  if (await sentToday(tenantId) >= cap) throw new HttpError(429, `Today's sending limit (${cap}) is reached. It resets at midnight.`);

  // Check the address once (it costs a credit), then trust the stored grade.
  if (verifierConfigured(env)) {
    let grade = contact.verification_status;
    if (!['verified', 'risky', 'invalid'].includes(grade)) {
      grade = (await verifyEmail(to, { env })).grade;
      if (grade !== 'unknown') await knex('contacts').where('id', contact.id).update({ verification_status: grade });
    }
    if (!sendableGrade(grade, env)) {
      const why = grade === 'invalid' ? 'would bounce'
        : grade === 'risky' ? 'is on a catch-all domain (set OUTREACH_SEND_RISKY=true to allow)'
          : "couldn't be confirmed";
      throw new HttpError(400, `${to} ${why}, so it was not sent.`);
    }
  }

  const text = withPostalAddress(row.body, address);
  const claimed = await knex('outreach')
    .where({ id: outreachId, tenant_id: tenantId, approval_state: 'approved' })
    .update({ approval_state: 'sending', sent_at: knex.fn.now(), updated_at: knex.fn.now() });
  if (!claimed) throw new HttpError(409, 'This message is already being sent.');

  const from = smtpConfig(env).fromAddress;
  let delivery;
  try {
    delivery = await sendMail({ to, subject: row.subject, text, headers: { 'List-Unsubscribe': `<mailto:${from}?subject=unsubscribe>` } }, env);
  } catch (err) {
    await knex('outreach').where('id', outreachId).update({
      approval_state: 'approved', sent_at: null, error: String(err.message || err).slice(0, 500), updated_at: knex.fn.now(),
    });
    throw err;
  }

  await knex('outreach').where('id', outreachId).update({
    approval_state: 'sent', body: text, provider: 'smtp', message_id: delivery.messageId, error: null,
    sent_at: knex.fn.now(), updated_at: knex.fn.now(),
  });
  await knex('accounts').where({ id: row.account_id, tenant_id: tenantId })
    .whereIn('warmth_state', ['Cold', 'PreWarm', 'Warm'])
    .update({ warmth_state: 'Engaged', updated_at: knex.fn.now() });

  return { outreachId, sent: true, provider: 'smtp', to, messageId: delivery.messageId };
}

export async function recordOutreachReply({ outreachId, outcome = 'replied_positive', notes = '', tenantId }) {
  const allowed = ['replied_positive', 'replied_negative', 'opt_out', 'bounce', 'meeting', 'proposal', 'won', 'lost'];
  if (!allowed.includes(outcome)) throw new HttpError(400, 'Unknown outreach outcome');
  const outreach = await knex('outreach').where({ id: outreachId, tenant_id: tenantId }).first();
  if (!outreach) throw new HttpError(404, 'Outreach record not found');
  if (['opt_out', 'bounce'].includes(outcome)) {
    const contact = await knex('contacts').where({ id: outreach.contact_id }).first();
    if (contact?.work_email) await addSuppression({ target: contact.work_email, reason: outcome });
  }
  await knex.transaction(async trx => {
    const row = await trx('outreach').where({ id: outreachId, tenant_id: tenantId }).forUpdate().first();
    if (row.outcome === outcome) return;
    await trx('outreach').where('id', outreachId).update({ outcome, updated_at: trx.fn.now() });
    if (['replied_positive', 'meeting', 'proposal', 'won', 'lost'].includes(outcome)) {
      await trx('accounts').where({ id: row.account_id, tenant_id: tenantId }).whereNot('warmth_state', 'Suppressed').update({ warmth_state: outcome === 'replied_positive' ? 'Engaged' : 'Opportunity' });
      await trx('outcomes').insert({ id: uid('outc_'), account_id: row.account_id, outreach_id: outreachId, meeting: outcome === 'meeting', proposal: outcome === 'proposal', won_lost: ['won', 'lost'].includes(outcome) ? outcome : 'pending', notes: String(notes).slice(0, 5000) });
    }
  });
  return { success: true, outcome };
}
