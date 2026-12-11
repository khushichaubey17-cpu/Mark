/**
 * Address checks before LeadOS sends, with Reoon (REOON_API_KEY, the same
 * account Sellbird uses). Graded like Sellbird so both senders agree:
 *
 *   verified  deliverable                                  sent
 *   risky     catch-all domain, can't be confirmed         sent only with OUTREACH_SEND_RISKY=true
 *   invalid   bounces, disabled, disposable, spam trap     never sent
 *   unknown   the checker couldn't tell                    never sent
 *
 * Each check spends one credit (the free plan has 20 a day plus 100 extra),
 * so a verified address is stored on the contact and never checked twice.
 */

const ENDPOINT = 'https://emailverifier.reoon.com/api/v1/verify';
const INVALID = new Set(['invalid', 'disabled', 'disposable', 'spamtrap', 'inbox_full']);

export function verifierConfigured(env = process.env) {
  return Boolean(String(env.REOON_API_KEY || '').trim());
}

export function gradeReoon(data) {
  const status = String(data?.status || '').toLowerCase();
  if (status === 'safe' || status === 'valid') return 'verified';
  if (status === 'role_account') return data?.is_deliverable === true ? 'verified' : 'unknown';
  if (status === 'catch_all' || data?.is_catch_all) return 'risky';
  if (INVALID.has(status)) return 'invalid';
  return 'unknown';
}

/** { grade, status } for one address. Never throws: a failed check is 'unknown'. */
export async function verifyEmail(email, { env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
  const key = String(env.REOON_API_KEY || '').trim();
  if (!key) return { grade: 'unknown', status: 'not_configured' };
  const url = `${ENDPOINT}?${new URLSearchParams({ email, key, mode: 'power' })}`;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { grade: 'unknown', status: `http_${res.status}` };
    const data = await res.json();
    return { grade: gradeReoon(data), status: String(data?.status || 'unknown') };
  } catch (err) {
    return { grade: 'unknown', status: err?.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

export function sendableGrade(grade, env = process.env) {
  if (grade === 'verified') return true;
  if (grade === 'risky') return /^(1|true|yes)$/i.test(String(env.OUTREACH_SEND_RISKY || ''));
  return false;
}
