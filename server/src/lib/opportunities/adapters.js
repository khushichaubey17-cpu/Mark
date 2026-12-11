import { publicFetch } from '../publicFetch.js';
import { normalizeSourceUrl } from './config.js';

export function adapterStatus() {
  return {
    luna: { configured: !!process.env.OPENAI_API_KEY },
    gemini: { configured: !!process.env.GEMINI_API_KEY },
    brightdata: {
      configured: !!(
        process.env.BRIGHTDATA_API_KEY && process.env.BRIGHTDATA_SERP_ZONE
      ),
    },
    hunter: { configured: !!process.env.HUNTER_API_KEY },
    unlocker: {
      configured: !!(
        process.env.BRIGHTDATA_API_KEY && process.env.BRIGHTDATA_UNLOCKER_ZONE
      ),
    },
    crawl4ai: { configured: !!process.env.CRAWL4AI_URL },
    javascript: { configured: !!process.env.PLAYWRIGHT_EXECUTABLE_PATH },
  };
}
async function jsonResponse(r, provider) {
  if (!r.ok) {
    const e = new Error(`${provider} request failed (HTTP ${r.status}).`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}
export async function brightSearch(query, country = 'United States') {
  const gl =
    {
      India: 'in',
      'United States': 'us',
      'United Kingdom': 'gb',
      Canada: 'ca',
      Australia: 'au',
    }[country] || 'us';
  const url = new URL('https://www.google.com/search');
  url.search = new URLSearchParams({
    q: query,
    hl: 'en',
    gl,
    brd_json: '1',
  }).toString();
  const r = await fetch('https://api.brightdata.com/request', {
    method: 'POST',
    signal: AbortSignal.timeout(45000),
    headers: {
      Authorization: 'Bearer ' + process.env.BRIGHTDATA_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      zone: process.env.BRIGHTDATA_SERP_ZONE,
      url: url.href,
      format: 'raw',
    }),
  });
  const data = await jsonResponse(r, 'Bright Data');
  if (!Array.isArray(data.organic))
    throw new Error(
      'Bright Data SERP did not return structured organic results.',
    );
  return { rows: data.organic, billedUnits: 1 };
}
export async function unlockPage(url) {
  // Validate the target through our pinned public transport before any managed call.
  // A failed validation stops here; managed services never fetch arbitrary LAN URLs.
  await publicFetch(url, { maxBytes: 1048576 });
  const r = await fetch('https://api.brightdata.com/request', {
    method: 'POST',
    signal: AbortSignal.timeout(45000),
    headers: {
      Authorization: 'Bearer ' + process.env.BRIGHTDATA_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      zone: process.env.BRIGHTDATA_UNLOCKER_ZONE,
      url,
      format: 'raw',
    }),
  });
  if (!r.ok) {
    const e = new Error('Managed fetch failed.');
    e.status = r.status;
    throw e;
  }
  const text = await boundedText(r, 1048576);
  return { text, billedUnits: 1 };
}
async function boundedText(r, max) {
  let size = 0;
  const chunks = [];
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > max) throw new Error('Provider response exceeded size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function hunterLookup(domain) {
  // Only one result. Never send email or create a Hunter campaign/list.
  const r = await fetch(
    'https://api.hunter.io/v2/domain-search?' +
      new URLSearchParams({ domain, limit: '1', type: 'generic' }),
    {
      headers: { Authorization: 'Bearer ' + process.env.HUNTER_API_KEY },
      signal: AbortSignal.timeout(30000),
    },
  );
  const data = await jsonResponse(r, 'Hunter');
  return {
    emails: data.data?.emails || [],
    billedUnits: Number(r.headers.get('x-credits-used') || 1),
    unit: r.headers.get('x-credits-unit') || 'credit',
  };
}
export async function crawl4Extract(url) {
  if (!normalizeSourceUrl(url)) throw new Error('Invalid extraction target.');
  // URL is an operator-controlled deployment setting, not a request parameter.
  const r = await fetch(new URL('/crawl', process.env.CRAWL4AI_URL), {
    method: 'POST',
    signal: AbortSignal.timeout(45000),
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.CRAWL4AI_API_TOKEN
        ? { Authorization: 'Bearer ' + process.env.CRAWL4AI_API_TOKEN }
        : {}),
    },
    body: JSON.stringify({
      urls: [url],
      browser_config: { type: 'BrowserConfig', params: { headless: true } },
      crawler_config: {
        type: 'CrawlerRunConfig',
        params: { cache_mode: 'BYPASS' },
      },
    }),
  });
  const data = await jsonResponse(r, 'Crawl4AI'),
    row = data.results?.[0];
  return {
    text: row?.markdown?.raw_markdown || row?.markdown || '',
    billedUnits: 1,
  };
}
