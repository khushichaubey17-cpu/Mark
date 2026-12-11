import { meteredCall } from './metered.js';
import { loadProviders } from './registry.js';
import { HttpError } from '../util.js';
import { sanitizeHtml, sourceDate, extractBudgetFromText } from '../foreignDeals/sources.js';

function publishedDate(value) {
  if (!value) return null;
  const relative = String(value).match(/^(\d+)\s+(hour|day|week)s?\s+ago$/i);
  if (relative) return new Date(Date.now() - Number(relative[1]) * ({ hour: 3600000, day: 86400000, week: 604800000 }[relative[2].toLowerCase()]));
  return sourceDate(value);
}

// Explicitly opted-in search discovery. No result is treated as verified merely
// because it appeared in a SERP; normal freshness and source gates still apply.
export async function discoverWithBrightData({ runId, queries, market = 'United States' }) {
  if (!process.env.BRIGHTDATA_API_KEY || !process.env.BRIGHTDATA_SERP_ZONE) {
    throw new HttpError(503, 'Bright Data requires BRIGHTDATA_API_KEY and BRIGHTDATA_SERP_ZONE.');
  }
  const candidates = [];
  for (const query of queries) {
    const provider = (await loadProviders(true)).brightdata_serp;
    const url = new URL('https://www.google.com/search');
    url.search = new URLSearchParams({ q: query, hl: 'en', gl: market === 'India' ? 'in' : 'us', tbs: 'qdr:w', brd_json: '1' }).toString();
    const data = await meteredCall({ runId, providerId: 'brightdata_serp', stage: 'discovery_serp', reserveUsd: Number(provider?.unit_rate),
      call: async () => {
        const response = await fetch('https://api.brightdata.com/request', {
          method: 'POST', headers: { Authorization: 'Bearer ' + process.env.BRIGHTDATA_API_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ zone: process.env.BRIGHTDATA_SERP_ZONE, url: url.href, format: 'raw' }), signal: AbortSignal.timeout(45000),
        });
        if (!response.ok) throw new HttpError(502, `Bright Data search failed (HTTP ${response.status}).`);
        const json = await response.json();
        if (!Array.isArray(json.organic)) throw new HttpError(502, 'Bright Data returned no structured organic results. Check the SERP zone.');
        return json;
      } });
    for (const row of data.organic) {
      if (!/^https?:\/\//i.test(row.link || '') || !row.title) continue;
      const text = sanitizeHtml(row.description || row.snippet || '');
      candidates.push({ sourcePlatform: 'web_community', sourceUrl: row.link, projectTitle: sanitizeHtml(row.title).slice(0, 160),
        sanitizedDescription: text, rawRequirement: text, country: 'Unknown',
        sourcePublishedAt: publishedDate(row.date || row.published_at), currency: 'USD',
        ...extractBudgetFromText(text), contactUrl: row.link });
    }
  }
  return candidates;
}
