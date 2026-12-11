/**
 * API client. One place that knows about headers, error shapes and the acting
 * user, so no component ever calls fetch directly.
 */

let actingUser = localStorage.getItem('actingUserId') || null;

export function setActingUser(id) {
  actingUser = id;
  if (id) localStorage.setItem('actingUserId', id);
  else localStorage.removeItem('actingUserId');
}

export function getActingUser() {
  return actingUser;
}

async function request(path, { method = 'GET', body, signal } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (actingUser) headers['x-user-id'] = actingUser;

  const res = await fetch('/api' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  let json = null;
  try {
    json = await res.json();
  } catch {
    // fall through - some responses legitimately have no body
  }

  if (!res.ok) {
    const err = new Error(json?.error || 'Request failed (' + res.status + ')');
    err.status = res.status;
    err.details = json?.details;
    throw err;
  }
  return json;
}

export const workspaceRequest = (path, options) => request('/legion' + path, options);

export const api = {
  bootstrap: () => request('/meta/bootstrap'),
  health: () => request('/meta/health'),
  usage: () => request('/meta/usage'),
  estimate: (body) => request('/meta/estimate', { method: 'POST', body }),

  searchAreas: (q, signal) => request('/discovery/areas/search?q=' + encodeURIComponent(q) + '&limit=10', { signal }),
  listAreas: () => request('/discovery/areas'),
  saveArea: (body) => request('/discovery/areas', { method: 'POST', body }),
  deleteArea: (id) => request('/discovery/areas/' + id, { method: 'DELETE' }),

  startRun: (body) => request('/discovery/runs', { method: 'POST', body }),
  listRuns: (limit = 500) => request('/discovery/runs?limit=' + limit),
  getRun: (id) => request('/discovery/runs/' + id),
  cancelRun: (id) => request('/discovery/runs/' + id + '/cancel', { method: 'POST' }),

  // An optional AbortSignal lets a screen drop a request the user has already
  // moved past, so an older answer can never land on top of a newer one.
  listLeads: (params, signal) => request('/leads?' + new URLSearchParams(params), { signal }),
  board: (params, signal) => request('/leads/board?' + new URLSearchParams(params || {}), { signal }),
  leadFacets: (params, signal) => request('/leads/facets?' + new URLSearchParams(params || {}), { signal }),
  leadCount: (params, signal) => request('/leads/count?' + new URLSearchParams(params || {}), { signal }),
  getLead: (id) => request('/leads/' + id),
  patchLead: (id, body) => request('/leads/' + id, { method: 'PATCH', body }),
  moveStage: (id, body) => request('/leads/' + id + '/stage', { method: 'POST', body }),
  reviewLeads: (body) => request('/leads/review', { method: 'POST', body }),
  assignLeads: (body) => request('/leads/assign', { method: 'POST', body }),
  logActivity: (id, body) => request('/leads/' + id + '/activities', { method: 'POST', body }),
  auditLead: (id, psi) => request('/leads/' + id + '/audit' + (psi ? '?pagespeed=true' : ''), { method: 'POST' }),
  markDnc: (id, body) => request('/leads/' + id + '/dnc', { method: 'POST', body }),
  verifyLead: (id, body) => request('/leads/' + id + '/verify', { method: 'POST', body }),
  enrichMaps: (id) => request('/leads/' + id + '/enrich-maps', { method: 'POST' }),
  enrichMapsBulk: (body) => request('/leads/enrich-maps', { method: 'POST', body }),
  enrichInstagram: (id) => request('/leads/' + id + '/enrich-instagram', { method: 'POST' }),
  enrichSocial: (id) => request('/leads/' + id + '/enrich-social', { method: 'POST' }),
  enrichSocialBulk: (body) => request('/leads/enrich-social', { method: 'POST', body }),
  recordInstagram: (id, body) => request('/leads/' + id + '/instagram', { method: 'POST', body }),
  setExclusion: (id, body) => request('/leads/' + id + '/exclusion', { method: 'POST', body }),
  resolveCandidate: (id, field, accept) => request('/leads/' + id + '/candidates/' + field, { method: 'POST', body: { accept } }),
  refreshStale: () => request('/leads/refresh-stale', { method: 'POST' }),
  appCheck: (id) => request('/leads/' + id + '/app-check', { method: 'POST' }),
  appCheckBulk: (body) => request('/leads/app-check', { method: 'POST', body }),
  appSummary: () => request('/leads/apps/summary'),

  verifyByResearch: (id) => request('/ai/leads/' + id + '/verify-by-research', { method: 'POST' }),
  research: (id, force) => request('/ai/leads/' + id + '/research' + (force ? '?force=true' : '')),
  brief: (id, force) => request('/ai/leads/' + id + '/brief' + (force ? '?force=true' : '')),
  whatsapp: (id, force) => request('/ai/leads/' + id + '/whatsapp' + (force ? '?force=true' : '')),
  nextStep: (id, force) => request('/ai/leads/' + id + '/next-step' + (force ? '?force=true' : '')),
  extractNote: (id, body) => request('/ai/leads/' + id + '/extract-note', { method: 'POST', body }),
  suggestionAction: (id, body) => request('/ai/suggestions/' + id + '/action', { method: 'POST', body }),
  aiQuality: () => request('/ai/quality'),
  aiStatus: () => request('/ai/status'),

  funnel: () => request('/analytics/funnel'),
  scoreBands: () => request('/analytics/score-bands'),
  weightSignal: () => request('/analytics/weight-signal'),
  lossReasons: () => request('/analytics/loss-reasons'),
  repStats: () => request('/analytics/reps'),
  categoryStats: () => request('/analytics/categories'),
  due: () => request('/analytics/due'),

  // Foreign Deals Intelligence (TL-SALES-FOREIGN-001)
  listForeignDeals: (params, signal) => request('/foreign-deals?' + new URLSearchParams(params || {}), { signal }),
  foreignDealsMetrics: () => request('/foreign-deals/metrics'),
  foreignDealsWeeklyDigest: () => request('/foreign-deals/weekly-digest'),
  getForeignDeal: (id) => request('/foreign-deals/' + id),
  syncForeignDeals: () => request('/foreign-deals/sync', { method: 'POST' }),
  foreignDealsSyncStatus: (id, signal) => request('/foreign-deals/sync/' + id, { signal }),
  assignForeignDeal: (id, body) => request('/foreign-deals/' + id + '/assign', { method: 'POST', body }),
  rescoreForeignDeal: (id) => request('/foreign-deals/' + id + '/rescore', { method: 'POST' }),

  sellbirdOverview: () => request('/sellbird/overview'),
  sellbirdAccounts: (limit = 200, view = 'active') => request('/sellbird/accounts?limit=' + limit + '&view=' + view),
  sellbirdMail: (signal) => request('/sellbird/mail', { signal }),
  sellbirdDecide: (id, action) => request('/sellbird/mail/' + encodeURIComponent(id) + '/' + action, { method: 'POST' }),
  sellbirdExclude: (id, reason) => request('/sellbird/accounts/' + id + '/exclude', { method: 'POST', body: { reason } }),
  sellbirdRestore: (id) => request('/sellbird/accounts/' + id + '/restore', { method: 'POST' }),
  sellbirdSync: () => request('/sellbird/sync', { method: 'POST' }),
  sellbirdPush: (body) => request('/sellbird/push', { method: 'POST', body: body || {} }),
  sellbirdEstimate: (body) => request('/sellbird/discovery/estimate', { method: 'POST', body }),
  sellbirdDiscover: (body) => request('/sellbird/discovery', { method: 'POST', body }),
  sellbirdDiscovery: (signal) => request('/sellbird/discovery', { signal }),
  mailerStatus: () => request('/outreach/mailer'),
  prospectorOverview: (signal) => request('/prospector/overview', { signal }),
  prospectorUpdate: (body) => request('/prospector/state', { method: 'PATCH', body }),
  prospectorRun: () => request('/prospector/run', { method: 'POST' }),
  prospectorRefresh: () => request('/prospector/refresh', { method: 'POST' }),
  prospectorList: (params, signal) => request('/prospector/prospects?' + new URLSearchParams(params || {}), { signal }),
  prospectorGet: (host) => request('/prospector/prospects/' + encodeURIComponent(host)),
  prospectorPromote: (host) => request('/prospector/prospects/' + encodeURIComponent(host) + '/promote', { method: 'POST' }),
  prospectorSkip: (host) => request('/prospector/prospects/' + encodeURIComponent(host) + '/skip', { method: 'POST' }),
  mailerTest: (body) => request('/outreach/mailer/test', { method: 'POST', body: body || {} }),

  getScoring: () => request('/settings/scoring'),
  saveScoring: (body) => request('/settings/scoring', { method: 'POST', body }),
  users: () => request('/settings/users'),
  saveUser: (body) => request('/settings/users', { method: 'POST', body }),
  patchUser: (id, body) => request('/settings/users/' + id, { method: 'PATCH', body }),
  packages: () => request('/settings/packages'),
  patchPackage: (id, body) => request('/settings/packages/' + id, { method: 'PATCH', body }),
  catalog: () => request('/settings/catalog'),
  // Added in the UI rebuild: the Services tab used to call fetch() itself. Same endpoint, now behind the client like every other call.
  patchCatalogItem: (id, body) => request('/settings/catalog/' + id, { method: 'PATCH', body }),
  patchTenant: (body) => request('/settings/tenant', { method: 'PATCH', body }),
  maintenance: () => request('/settings/maintenance'),
  runMaintenance: (body) => request('/settings/maintenance/run', { method: 'POST', body }),

  storage: () => request('/settings/storage'),
  listBackups: () => request('/settings/backups'),
  createBackup: () => request('/settings/backups', { method: 'POST' }),
  restoreStoredBackup: (id) => request('/settings/backups/' + id + '/restore?confirm=replace-everything', { method: 'POST' }),
  // The file goes up as-is (gzipped JSON), not wrapped in JSON.
  restoreBackup: async (file) => {
    const res = await fetch('/api/settings/restore?confirm=replace-everything', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(json?.error || 'Restore failed (' + res.status + ')');
      err.status = res.status;
      throw err;
    }
    return json;
  },

  // Legion × Luna Platform Endpoints (PRD Section 9)
  estimateLeadRun: (body) => request('/lead-runs/estimate', { method: 'POST', body }),
  startLeadRun: (body) => request('/lead-runs', { method: 'POST', body }),
  foreignCohorts: () => request('/foreign-cohorts'),
  listLeadRuns: () => request('/lead-runs'),
  getLeadRun: (id) => request('/lead-runs/' + id),
  cancelLeadRun: (id) => request('/lead-runs/' + id + '/cancel', { method: 'POST' }),
  listAccounts: (params, signal) => request('/accounts?' + new URLSearchParams(params || {}), { signal }),
  getAccountEvidence: (id) => request('/accounts/' + id + '/evidence'),
  watchAccount: (id, body) => request('/accounts/' + id + '/watch', { method: 'POST', body }),
  reviewAccount: (id, body) => request('/accounts/' + id + '/review', { method: 'POST', body }),
  listPlatformProviders: () => request('/providers'),
  patchPlatformProvider: (id, body) => request('/providers/' + id, { method: 'PATCH', body }),
  getCostLedger: (params) => request('/costs?' + new URLSearchParams(params || {})),
  approveOutreach: (id) => request('/outreach/' + id + '/approve', { method: 'POST' }),
  sendOutreach: (id) => request('/outreach/' + id + '/send', { method: 'POST' }),
  addSuppression: (body) => request('/suppression', { method: 'POST', body }),
  suppressOutreach: (id, body) => request('/outreach/' + id + '/suppress', { method: 'POST', body }),
};

export default api;
