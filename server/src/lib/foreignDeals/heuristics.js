import crypto from 'node:crypto';

/**
 * Hard Rejection Filter (Zero Tolerance)
 * Rejects non-commercial signals, job-seekers, low budget, or restricted contracts.
 */
export const NEGATIVE_PATTERNS = /\b(w2 only|c2c only|us citizen only|clearance required|relocation assistance|security clearance|must be us citizen|onsite only|on-site only|for hire|hire me|my portfolio|open to work|open for work|looking for a job|seeking a job|seeking employment|seeking work|available for hire|equity only|unpaid|revenue share only)\b|\[for hire\]/i;

export const MIN_DISCLOSED_BUDGET = 1500;
export const MAX_AGE_DAYS = 7;

/**
 * Computes a deterministic SHA-256 hash for deduplication.
 * Spec: hash(source_url + normalized_text) or hash(link + cleanTitle)
 */
export function computeContentHash(sourceUrl = '', text = '') {
  const normUrl = String(sourceUrl || '').trim().toLowerCase();
  const normText = String(text || '').trim().replace(/\s+/g, ' ');
  return crypto
    .createHash('sha256')
    .update(`${normUrl}|${normText}`)
    .digest('hex');
}

/**
 * Deterministic Heuristic Gate (0 TOKENS)
 * Evaluates candidate without invoking any LLM API.
 * 
 * Returns:
 * {
 *   pass: boolean,
 *   reason?: string,
 *   contentHash: string,
 *   ageInDays: number
 * }
 */
export function evaluateDeterministicGate(candidate, now = new Date()) {
  const title = String(candidate.projectTitle || candidate.title || '').trim();
  const desc = String(candidate.sanitizedDescription || candidate.description || candidate.rawRequirement || '').trim();
  const url = String(candidate.sourceUrl || candidate.url || '').trim();
  const publishedAt = candidate.sourcePublishedAt || candidate.publishedAt
    ? new Date(candidate.sourcePublishedAt || candidate.publishedAt)
    : now;

  const contentHash = computeContentHash(url, JSON.stringify({ title, desc, budget: candidate.disclosedBudget ?? null, currency: candidate.currency || 'USD' }));
  if (!/^https?:\/\//i.test(url) || !title || !Number.isFinite(publishedAt.getTime()) || (!candidate.sourcePublishedAt && !candidate.publishedAt)) {
    return { pass: false, reason: 'DROP: Missing valid source URL, title or publication date', contentHash, ageInDays: null };
  }

  // 1. Drop stale items (> 7 days since publication)
  const ageInDays = (now.getTime() - publishedAt.getTime()) / (1000 * 3600 * 24);
  if (ageInDays < -1 || ageInDays > MAX_AGE_DAYS) {
    return {
      pass: false,
      reason: `DROP: Stale (> ${MAX_AGE_DAYS} days since publication, age=${ageInDays.toFixed(1)}d)`,
      contentHash,
      ageInDays,
    };
  }

  // 2. Negative keyword rejection (W2, clearance, US Citizen on-site, job seekers, equity only, etc.)
  const combinedText = `${title} ${desc}`;
  if (NEGATIVE_PATTERNS.test(combinedText)) {
    const match = combinedText.match(NEGATIVE_PATTERNS);
    return {
      pass: false,
      reason: `DROP: Non-outsourcing or job-seeker constraint matched "${match ? match[0] : 'negative pattern'}"`,
      contentHash,
      ageInDays,
    };
  }

  // 3. Budget Threshold: Reject fixed budgets < $1,500
  // Note: If budget is disclosed and < $1,500, drop. If budget is null (hourly or undisclosed), allow through.
  const disclosedBudget = candidate.disclosedBudget !== undefined ? candidate.disclosedBudget : candidate.budget;
  if (disclosedBudget !== null && disclosedBudget !== undefined) {
    const budgetNum = Number(disclosedBudget);
    if (!Number.isNaN(budgetNum) && budgetNum > 0 && budgetNum < MIN_DISCLOSED_BUDGET) {
      return {
        pass: false,
        reason: `DROP: Under-budget fixed disclosed budget ($${budgetNum} < $${MIN_DISCLOSED_BUDGET})`,
        contentHash,
        ageInDays,
      };
    }
  }

  return {
    pass: true,
    reason: null,
    contentHash,
    ageInDays,
  };
}
