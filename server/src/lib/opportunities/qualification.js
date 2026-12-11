const text = (value) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// A model score never substitutes for evidence of the particular service need.
export function qualifyNeed(
  a,
  pages,
  { matches, services = [], confirmedIntent = false } = {},
) {
  const service = String(a.service || '').trim();
  const quote = text(a.needQuote);
  const source = pages.find(
    (p) =>
      p.status === 'ok' &&
      p.url === a.needSourceUrl &&
      quote.length >= 20 &&
      text(p.text).includes(quote),
  );
  let capability = ['present', 'absent', 'unknown'].includes(
    a.existingCapability,
  )
    ? a.existingCapability
    : 'unknown';
  if (
    /book|appointment/i.test(service) &&
    pages.some((p) => p.status === 'ok' && p.audit?.conversion?.booking)
  )
    capability = 'present';
  const allowed =
    !!service &&
    (!services.length || services.some((s) => text(s) === text(service)));
  const material =
    a.needSeverity === 'material' && a.needRelevantToService === true;
  const quoteIsMinor = /meta description|copyright|meta title|title tag/i.test(
    quote,
  );
  const gap =
    capability === 'present'
      ? a.existingSolutionGap === true
      : capability === 'absent'
        ? true
        : confirmedIntent;
  const demonstratedNeed =
    !!source && material && !quoteIsMinor && gap && allowed;
  const outcome = !matches
    ? 'not_fit'
    : demonstratedNeed
      ? 'outreach_candidate'
      : !pages.some((p) => p.status === 'ok') ||
          (!!source && material && capability === 'unknown')
        ? 'needs_investigation'
        : 'watchlist';
  const reason = !matches
    ? 'Business or geography does not match the search.'
    : demonstratedNeed
      ? 'A material, service-specific problem is supported by fetched evidence; human review required.'
      : capability === 'present'
        ? 'An existing solution is present; no evidenced material gap justifies this pitch.'
        : 'A service-specific need is unconfirmed. Missing detection and expansion alone do not qualify a pitch.';
  return {
    outcome,
    demonstratedNeed,
    existingCapability: capability,
    qualificationReason: reason,
    needScore: demonstratedNeed
      ? Math.max(0, Math.min(100, Number(a.needScore) || 0))
      : 0,
    intentScore: confirmedIntent ? 100 : 0,
    needSourceUrl: source?.url || null,
    needQuote: source ? String(a.needQuote).trim() : '',
  };
}
