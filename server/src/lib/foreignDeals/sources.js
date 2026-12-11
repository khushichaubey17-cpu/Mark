import { XMLParser } from 'fast-xml-parser';
import crypto from 'node:crypto';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

// Upwork retired its public RSS feeds. Only explicitly configured permitted feeds are polled.
export const DEFAULT_UPWORK_FEEDS = (process.env.FOREIGN_DEALS_RSS_FEEDS || '')
  .split(',').map(x => x.trim()).filter(Boolean);

const firstText = value => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return firstText(value[0]);
  if (value && typeof value === 'object') return firstText(value.eng || value.ENG || Object.values(value)[0]);
  return '';
};
export function sourceDate(value) {
  if (!value) return null;
  const text = String(value);
  const d = new Date(/^\d{8}$/.test(text) ? `${text.slice(0,4)}-${text.slice(4,6)}-${text.slice(6,8)}` : text);
  return Number.isFinite(d.getTime()) ? d : null;
}


export const REDDIT_INTENT_FEEDS = [
  'https://www.reddit.com/r/forhire/search.json?q=flair%3Ahiring+("developer"+OR+"agency"+OR+"MVP"+OR+"AI")&sort=new&restrict_sr=1',
  'https://www.reddit.com/r/SaaS/search.json?q=("looking+for+a+developer"+OR+"need+a+developer"+OR+"hiring+an+agency"+OR+"looking+for+an+agency")&sort=new&restrict_sr=1',
  'https://www.reddit.com/r/startups/search.json?q=("looking+for+a+developer"+OR+"need+a+developer"+OR+"hiring+an+agency")&sort=new&restrict_sr=1',
  'https://www.reddit.com/r/Entrepreneur/search.json?q=("looking+for+a+developer"+OR+"need+an+agency"+OR+"build+an+app")&sort=new&restrict_sr=1',
];

export const WEB_RADAR_FEEDS = [
  'https://news.google.com/rss/search?q=%22looking+for+a+developer%22+OR+%22need+a+developer+to+build%22+OR+%22hiring+an+agency%22+OR+%22looking+for+an+agency%22&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/search?q=site:x.com+OR+site:twitter.com+%22looking+for+a+developer%22+OR+%22need+a+dev+team%22+OR+%22looking+for+a+dev+agency%22&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/search?q=site:linkedin.com/posts+%22looking+to+hire+an+agency%22+OR+%22looking+for+a+dev+agency%22+OR+%22need+an+agency+to+build%22&hl=en-US&gl=US&ceid=US:en',
  'https://weworkremotely.com/categories/remote-programming-jobs.rss',
];

/**
 * Strips HTML tags and unescapes common HTML entities.
 */
export function sanitizeHtml(html = '') {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses budget and metadata from text or HTML.
 */
export function extractBudgetFromText(rawText = '') {
  let disclosedBudget = null;
  let estimatedBudgetMin = null;
  let estimatedBudgetMax = null;
  let isBudgetDisclosed = false;

  if (!rawText) {
    return { disclosedBudget, estimatedBudgetMin, estimatedBudgetMax, isBudgetDisclosed };
  }

  // Look for fixed budget: Budget: $5,000 or Budget: $5000 or $5k budget
  const budgetMatch = rawText.match(/\b(?:budget|fixed|compensation)\b[^\d$]{0,20}\$([0-9,]+(?:\.[0-9]{2})?)(?:\s*(?:k|grand))?/i)
    || rawText.match(/\$([0-9,]+(?:\.[0-9]{2})?)\s*(?:k|grand)?\s*(?:budget|total|fixed)/i);

  if (budgetMatch) {
    let parsed = parseFloat(budgetMatch[1].replace(/,/g, ''));
    if (/k|grand/i.test(budgetMatch[0]) && parsed < 500) {
      parsed *= 1000;
    }
    if (!Number.isNaN(parsed) && parsed > 0) {
      disclosedBudget = parsed;
      estimatedBudgetMin = parsed;
      estimatedBudgetMax = parsed;
      isBudgetDisclosed = true;
    }
  }

  // Look for budget range: $3,000 - $8,000 or $3k - $8k
  const rangeMatch = rawText.match(/\$([0-9,]+)\s*(?:k)?\s*[-–to]+\s*\$([0-9,]+)\s*(?:k)?/i);
  if (rangeMatch) {
    let min = parseFloat(rangeMatch[1].replace(/,/g, ''));
    let max = parseFloat(rangeMatch[2].replace(/,/g, ''));
    if (/k/i.test(rangeMatch[0])) {
      if (min < 500) min *= 1000;
      if (max < 500) max *= 1000;
    }
    if (!Number.isNaN(min) && !Number.isNaN(max) && min > 0) {
      estimatedBudgetMin = min;
      estimatedBudgetMax = max;
      // A published range is retained as a range, not invented as a fixed total.
      disclosedBudget = null;
      isBudgetDisclosed = false;
    }
  }

  return { disclosedBudget, estimatedBudgetMin, estimatedBudgetMax, isBudgetDisclosed };
}

/**
 * Parses budget, hourly rates, and country from raw Upwork RSS job description text or HTML.
 */
export function parseUpworkMeta(rawHtml = '') {
  let disclosedBudget = null;
  let estimatedBudgetMin = null;
  let estimatedBudgetMax = null;
  let country = 'Unknown';
  let isBudgetDisclosed = false;

  if (!rawHtml) {
    return { disclosedBudget, estimatedBudgetMin, estimatedBudgetMax, country, isBudgetDisclosed };
  }

  // Look for fixed budget: <b>Budget</b>: $5,000 or Budget: $5000
  const budgetMatch = rawHtml.match(/<b>\s*Budget\s*<\/b>\s*:\s*\$([0-9,]+(?:\.[0-9]{2})?)/i)
    || rawHtml.match(/Budget\s*:\s*\$([0-9,]+(?:\.[0-9]{2})?)/i);
  if (budgetMatch) {
    const parsed = parseFloat(budgetMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(parsed)) {
      disclosedBudget = parsed;
      estimatedBudgetMin = parsed;
      estimatedBudgetMax = parsed;
      isBudgetDisclosed = true;
    }
  }

  // Look for hourly range: <b>Hourly Range</b>: $30.00-$60.00
  const hourlyMatch = rawHtml.match(/<b>\s*Hourly Range\s*<\/b>\s*:\s*\$([0-9,.]+)\s*-\s*\$([0-9,.]+)/i)
    || rawHtml.match(/Hourly Range\s*:\s*\$([0-9,.]+)\s*-\s*\$([0-9,.]+)/i);
  if (hourlyMatch) {
    const minH = parseFloat(hourlyMatch[1].replace(/,/g, ''));
    const maxH = parseFloat(hourlyMatch[2].replace(/,/g, ''));
    if (!Number.isNaN(minH) && !Number.isNaN(maxH)) {
      // Estimate 80-160 hours for typical MVP/engagement
      estimatedBudgetMin = Math.round(minH * 80);
      estimatedBudgetMax = Math.round(maxH * 160);
    }
  }

  // Look for country: <b>Country</b>: United States
  const countryMatch = rawHtml.match(/<b>\s*Country\s*<\/b>\s*:\s*([^<\n\r]+)/i)
    || rawHtml.match(/Country\s*:\s*([^<\n\r]+)/i);
  if (countryMatch) {
    country = countryMatch[1].trim();
  }

  return {
    disclosedBudget,
    estimatedBudgetMin,
    estimatedBudgetMax,
    country,
    isBudgetDisclosed,
  };
}

/**
 * 2.1 Upwork Real-Time Discovery
 * Fetches and parses Upwork RSS feed XML.
 */
export async function fetchUpworkRss({
  feedUrl,
  fetchImpl = fetch,
  timeoutMs = 15000,
} = {}) {
  try {
    const res = await fetchImpl(feedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 TanzLeadAI/2.0',
        'Accept': 'application/rss+xml, application/xml, text/xml; q=0.9',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      console.warn(`[foreign-deals] Upwork feed returned status ${res.status}: ${feedUrl}`);
      throw new Error(`RSS HTTP ${res.status}`);
    }

    const xmlData = await res.text();
    return parseUpworkXml(xmlData);
  } catch (err) {
    throw new Error('RSS source failed: ' + err.message);
  }
}

/**
 * Parses raw XML string from Upwork RSS into structured candidate records.
 */
export function parseUpworkXml(xmlData) {
  if (!xmlData || typeof xmlData !== 'string') return [];
  try {
    const parsed = xmlParser.parse(xmlData);
    let rawItems = parsed.rss?.channel?.item || [];
    if (!Array.isArray(rawItems)) {
      rawItems = [rawItems].filter(Boolean);
    }

    return rawItems.map((item) => {
      const rawTitle = String(item.title || '');
      const rawDesc = String(item.description || '');
      const link = String(item.link || item.guid || '').trim();
      const cleanTitle = sanitizeHtml(rawTitle);
      const cleanDesc = sanitizeHtml(rawDesc);
      const publishedAt = sourceDate(item.pubDate || item.date);
      const meta = parseUpworkMeta(rawDesc);

      return {
        sourcePlatform: 'upwork',
        sourceUrl: link,
        externalId: link.split('~')?.[1]?.replace(/\/$/, '') || null,
        authorHandle: null,
        authorName: null,
        projectTitle: cleanTitle,
        rawRequirement: rawDesc,
        sanitizedDescription: cleanDesc.slice(0, 2000),
        country: meta.country || 'Unknown',
        isBudgetDisclosed: meta.isBudgetDisclosed,
        disclosedBudget: meta.disclosedBudget,
        estimatedBudgetMin: meta.estimatedBudgetMin || (meta.disclosedBudget ? meta.disclosedBudget * 0.8 : 3000),
        estimatedBudgetMax: meta.estimatedBudgetMax || (meta.disclosedBudget ? meta.disclosedBudget * 1.3 : 10000),
        currency: 'USD',
        serviceCategory: detectServiceCategory(cleanTitle + ' ' + cleanDesc),
        sourcePublishedAt: publishedAt,
        clientName: null,
        companyName: null,
        companyWebsite: null,
        contactEmail: null,
        contactUrl: link,
      };
    }).filter((c) => c.sourceUrl && c.projectTitle);
  } catch (err) {
    console.warn('[foreign-deals] XML parser error:', err.message);
    return [];
  }
}

/**
 * 2.2 Reddit Intent Streams (JSON API)
 * Queries r/forhire [HIRING], r/SaaS, r/startups, r/Entrepreneur for live buying posts.
 */
export async function fetchRedditIntentPosts({
  feedUrls = REDDIT_INTENT_FEEDS,
  fetchImpl = fetch,
  timeoutMs = 12000,
} = {}) {
  const candidates = [];

  for (const url of feedUrls) {
    try {
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TanzLeadAI-Scout/2.0',
          'Accept': 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        console.warn(`[foreign-deals] Reddit query returned ${res.status}: ${url}`);
        continue;
      }

      const json = await res.json();
      const children = json.data?.children || [];

      for (const entry of children) {
        const d = entry.data;
        if (!d || d.over_18 || d.pinned) continue;

        const rawTitle = String(d.title || '');
        const rawSelfText = String(d.selftext || '');

        // Hard filter: drop [FOR HIRE] posts immediately
        if (/\[for hire\]/i.test(rawTitle) || /\[for hire\]/i.test(rawSelfText)) continue;

        // Ensure active buying phrase or [HIRING]
        const combined = `${rawTitle} ${rawSelfText}`.toLowerCase();
        if (!/\[hiring\]|hiring|looking for|need someone|need a developer|need an agency|seeking|budget/i.test(combined)) {
          continue;
        }

        const cleanTitle = sanitizeHtml(rawTitle).replace(/^\[hiring\]\s*/i, '');
        const cleanDesc = sanitizeHtml(rawSelfText);
        const permalink = d.permalink ? `https://www.reddit.com${d.permalink}` : d.url;
        const author = d.author && d.author !== '[deleted]' ? d.author : null;
        const pubDate = d.created_utc ? sourceDate(new Date(d.created_utc * 1000).toISOString()) : null;
        const budgetMeta = extractBudgetFromText(`${cleanTitle} ${cleanDesc}`);

        candidates.push({
          sourcePlatform: 'reddit',
          sourceUrl: permalink,
          externalId: d.id ? `reddit_${d.id}` : null,
          authorHandle: author ? `u/${author}` : null,
          authorName: author,
          projectTitle: cleanTitle,
          rawRequirement: rawSelfText || rawTitle,
          sanitizedDescription: (cleanDesc || cleanTitle).slice(0, 2500),
          country: /remote/i.test(combined) ? 'Global / Remote' : 'International',
          isBudgetDisclosed: budgetMeta.isBudgetDisclosed,
          disclosedBudget: budgetMeta.disclosedBudget,
          estimatedBudgetMin: budgetMeta.estimatedBudgetMin || 3500,
          estimatedBudgetMax: budgetMeta.estimatedBudgetMax || 11000,
          currency: 'USD',
          serviceCategory: detectServiceCategory(cleanTitle + ' ' + cleanDesc),
          sourcePublishedAt: pubDate,
          clientName: author,
          companyName: null,
          companyWebsite: null,
          contactEmail: null,
          contactUrl: author ? `https://www.reddit.com/message/compose/?to=${author}&subject=${encodeURIComponent('Regarding your project: ' + cleanTitle.slice(0, 40))}` : permalink,
        });
      }
    } catch (err) {
      console.warn('[foreign-deals] Reddit fetch failed:', err.message);
    }
  }

  return candidates;
}

/**
 * 2.3 Hacker News: Algolia Real-Time Search API + Monthly WhoisHiring
 * Queries for comments & posts seeking developers/agencies in real time.
 */
export async function fetchHackerNewsIntent({
  fetchImpl = fetch,
  timeoutMs = 12000,
} = {}) {
  const candidates = [];

  try {
    // 1. Algolia HN search API for recent buying intent comments
    const queries = ['looking for a developer', 'seeking freelancer', 'seeking agency', 'need a developer'];
    const cutoff = Math.floor((Date.now() - 7 * 86400000) / 1000);
    const pages = await Promise.allSettled(queries.map(async query => {
      const params = new URLSearchParams({ tags: 'comment', query, numericFilters: `created_at_i>${cutoff}`, hitsPerPage: '20' });
      const response = await fetchImpl('https://hn.algolia.com/api/v1/search_by_date?' + params, {
        headers: { 'User-Agent': 'LegionLeadResearch/1.0' }, signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`HN search returned HTTP ${response.status}`);
      return response.json();
    }));
    const uniqueHits = new Map(pages.filter(p => p.status === 'fulfilled').flatMap(p => p.value.hits || []).map(hit => [hit.objectID, hit]));
    const res = { ok: true, json: async () => ({ hits: [...uniqueHits.values()] }) };
    if (res.ok) {
      const data = await res.json();
      const hits = data.hits || [];

      for (const h of hits) {
        const text = h.comment_text || '';
        if (!text || text.length < 40) continue;

        // Skip candidates advertising themselves
        if (/hire me|my portfolio|open to work|open for work|looking for a job/i.test(text)) continue;

        const cleanText = sanitizeHtml(text);
        const lines = cleanText.split('\n').map((l) => l.trim()).filter(Boolean);
        const header = lines[0] || 'Hacker News Project Opportunity';
        const link = `https://news.ycombinator.com/item?id=${h.objectID}`;
        const pubDate = sourceDate(h.created_at);
        const emailMatch = cleanText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        const budgetMeta = extractBudgetFromText(cleanText);

        candidates.push({
          sourcePlatform: 'hacker_news',
          sourceUrl: link,
          externalId: `hn_${h.objectID}`,
          authorHandle: h.author || null,
          authorName: h.author || null,
          projectTitle: header.slice(0, 150),
          rawRequirement: text,
          sanitizedDescription: cleanText.slice(0, 2500),
          country: /remote/i.test(cleanText) ? 'Global / Remote' : 'Unknown',
          isBudgetDisclosed: budgetMeta.isBudgetDisclosed,
          disclosedBudget: budgetMeta.disclosedBudget,
          estimatedBudgetMin: budgetMeta.estimatedBudgetMin || 4000,
          estimatedBudgetMax: budgetMeta.estimatedBudgetMax || 12000,
          currency: 'USD',
          serviceCategory: detectServiceCategory(cleanText),
          sourcePublishedAt: pubDate,
          clientName: h.author || null,
          companyName: null,
          companyWebsite: null,
          contactEmail: emailMatch ? emailMatch[0] : null,
          contactUrl: link,
        });
      }
    }
  } catch (err) {
    console.warn('[foreign-deals] HN Algolia search failed:', err.message);
  }

  // Also include monthly whoishiring freelancer thread comments
  try {
    const hnMonthly = await fetchHackerNewsFreelancer({ fetchImpl, timeoutMs });
    candidates.push(...hnMonthly);
  } catch (e) {
    // Non-fatal
  }

  return candidates;
}

/**
 * 2.4 Web-Wide Social & Founder Intent Radar
 * Ingests live Google Web/News RSS and WeWorkRemotely for live client requirements.
 * Captures posts from LinkedIn, Twitter/X, and public founder hubs.
 */
export async function fetchWebSocialRadar({
  radarUrls = WEB_RADAR_FEEDS,
  fetchImpl = fetch,
  timeoutMs = 12000,
} = {}) {
  const candidates = [];

  for (const url of radarUrls) {
    try {
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TanzLeadAI-Scout/2.0',
          'Accept': 'application/rss+xml, application/xml, text/xml; q=0.9',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) continue;

      const xmlText = await res.text();
      const parsed = xmlParser.parse(xmlText);
      let items = parsed.rss?.channel?.item || [];
      if (!Array.isArray(items)) items = [items].filter(Boolean);

      for (const item of items) {
        const rawTitle = String(item.title || '');
        const rawDesc = String(item.description || '');
        const link = String(item.link || item.guid || '').trim();
        if (!link || !rawTitle) continue;

        const cleanTitle = sanitizeHtml(rawTitle);
        const cleanDesc = sanitizeHtml(rawDesc);
        const combined = `${cleanTitle} ${cleanDesc}`.toLowerCase();

        // Hard filter: drop job seekers
        if (/hire me|my portfolio|open for work|open to work|looking for a job|seeking a job/i.test(combined)) {
          continue;
        }

        // Determine specific platform channel
        let platform = 'web_community';
        let authorHandle = null;

        if (/linkedin\.com/i.test(link) || /linkedin/i.test(cleanTitle)) {
          platform = 'linkedin_post';
          const match = link.match(/linkedin\.com\/in\/([a-zA-Z0-9-]+)/i);
          if (match) authorHandle = match[1];
        } else if (/x\.com|twitter\.com/i.test(link) || /twitter|x\.com/i.test(cleanTitle)) {
          platform = 'twitter_post';
          const match = link.match(/(?:x|twitter)\.com\/([a-zA-Z0-9_]+)/i);
          if (match && match[1] !== 'status') authorHandle = `@${match[1]}`;
        }

        const publishedAt = sourceDate(item.pubDate || item.date);
        const budgetMeta = extractBudgetFromText(`${cleanTitle} ${cleanDesc}`);

        candidates.push({
          sourcePlatform: platform,
          sourceUrl: link,
          externalId: crypto.createHash('md5').update(link).digest('hex').slice(0, 16),
          authorHandle,
          authorName: authorHandle ? authorHandle.replace('@', '') : null,
          projectTitle: cleanTitle.slice(0, 160),
          rawRequirement: rawDesc || rawTitle,
          sanitizedDescription: (cleanDesc || cleanTitle).slice(0, 2500),
          country: /remote/i.test(combined) ? 'Global / Remote' : 'International',
          isBudgetDisclosed: budgetMeta.isBudgetDisclosed,
          disclosedBudget: budgetMeta.disclosedBudget,
          estimatedBudgetMin: budgetMeta.estimatedBudgetMin || 4500,
          estimatedBudgetMax: budgetMeta.estimatedBudgetMax || 13500,
          currency: 'USD',
          serviceCategory: detectServiceCategory(cleanTitle + ' ' + cleanDesc),
          sourcePublishedAt: publishedAt,
          clientName: authorHandle || null,
          companyName: null,
          companyWebsite: null,
          contactEmail: null,
          contactUrl: link,
        });
      }
    } catch (err) {
      console.warn('[foreign-deals] Web radar fetch failed for:', url, err.message);
    }
  }

  return candidates;
}

/**
 * 2.5 Hacker News monthly whoishiring threads (legacy helper kept for completeness)
 */
export async function fetchHackerNewsFreelancer({
  fetchImpl = fetch,
  timeoutMs = 15000,
  maxComments = 20,
} = {}) {
  try {
    const userRes = await fetchImpl('https://hacker-news.firebaseio.com/v0/user/whoishiring.json', {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!userRes.ok) return [];

    const userData = await userRes.json();
    const submittedIds = (userData.submitted || []).slice(0, 8);

    let threadItem = null;
    for (const itemId of submittedIds) {
      const itemRes = await fetchImpl(`https://hacker-news.firebaseio.com/v0/item/${itemId}.json`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!itemRes.ok) continue;
      const item = await itemRes.json();
      if (item && item.title && /seeking freelancer/i.test(item.title)) {
        threadItem = item;
        break;
      }
    }

    if (!threadItem || !Array.isArray(threadItem.kids)) return [];

    const kidIds = threadItem.kids.slice(0, maxComments);
    const candidates = [];

    for (const kidId of kidIds) {
      const cRes = await fetchImpl(`https://hacker-news.firebaseio.com/v0/item/${kidId}.json`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!cRes.ok) continue;
      const c = await cRes.json();
      if (!c || c.deleted || !c.text) continue;

      const text = c.text;
      if (!/SEEKING FREELANCER/i.test(text)) continue;

      const cleanText = sanitizeHtml(text);
      const lines = cleanText.split('\n').map((l) => l.trim()).filter(Boolean);
      const headerLine = lines[0] || 'Hacker News Project Opportunity';
      const emailMatch = cleanText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const link = `https://news.ycombinator.com/item?id=${kidId}`;
      const pubDate = c.time ? new Date(c.time * 1000) : null;

      candidates.push({
        sourcePlatform: 'hacker_news',
        sourceUrl: link,
        externalId: String(kidId),
        authorHandle: c.by || null,
        authorName: c.by || null,
        projectTitle: headerLine.slice(0, 150),
        rawRequirement: text,
        sanitizedDescription: cleanText.slice(0, 2000),
        country: /remote/i.test(cleanText) ? 'Global / Remote' : 'Unknown',
        isBudgetDisclosed: false,
        disclosedBudget: null,
        estimatedBudgetMin: 3500,
        estimatedBudgetMax: 10500,
        currency: 'USD',
        serviceCategory: detectServiceCategory(cleanText),
        sourcePublishedAt: pubDate,
        clientName: c.by || null,
        companyName: null,
        companyWebsite: null,
        contactEmail: emailMatch ? emailMatch[0] : null,
        contactUrl: link,
      });
    }

    return candidates;
  } catch (err) {
    console.warn('[foreign-deals] Hacker News fetch failed:', err.message);
    return [];
  }
}

/**
 * Categorizes requirement text into Tanz Corp core services:
 * Web / Next.js, AI Agents, SaaS MVP, Mobile App, Cloud / Integrations.
 */
export function detectServiceCategory(text = '') {
  const t = text.toLowerCase();
  if (/\b(ai|ai agent|agent|llm|rag|chatbot|gpt|claude|vector|langchain|openai)\b/i.test(t)) {
    return 'AI Agents & LLM Systems';
  }
  if (/saas|mvp|crm|portal|dashboard|b2b/i.test(t)) {
    return 'SaaS MVP & Custom CRM';
  }
  if (/next\.js|react|fastapi|frontend|fullstack|node/i.test(t)) {
    return 'Fullstack Web Application';
  }
  if (/ios|android|react native|flutter|mobile app/i.test(t)) {
    return 'Mobile App Development';
  }
  if (/cloud|devops|aws|docker|kubernetes|pipeline|postgres/i.test(t)) {
    return 'Cloud Infrastructure & Data';
  }
  return 'Custom Software Engineering';
}

export async function fetchEuTedTenders({
  fetchImpl = fetch,
  timeoutMs = 15000,
  limit = 10,
} = {}) {
  try {
    const endpoint = 'https://api.ted.europa.eu/v3/notices/search';
    const payload = {
      query: `classification-cpv = 72000000 AND publication-date >= ${new Date(Date.now() - 7 * 86400000).toISOString().slice(0,10).replaceAll('-', '')} SORT BY publication-date DESC`,
      fields: ['notice-title', 'publication-number', 'publication-date', 'place-of-performance'],
      limit,
      page: 1,
      scope: 'ACTIVE',
    };

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'TanzLeadAI-Aggregator/2.0',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      console.warn(`[foreign-deals] EU TED API returned status ${res.status}`);
      throw new Error(`TED HTTP ${res.status}`);
    }

    const data = await res.json();
    const notices = data.notices || data.results || [];
    return notices.map((n) => {
      const rawTitle = typeof n['notice-title'] === 'object'
        ? (n['notice-title']?.eng || Object.values(n['notice-title'] || {})[0] || '')
        : (n.title || n.noticeTitle || n.name || 'EU Public Procurement IT Services');
      const title = String(rawTitle || 'EU Public Procurement IT Services');
      const pubNum = n['publication-number'] || n.ND || n.id || '';
      const link = typeof n.links?.html === 'string' ? n.links.html
        : n.links?.html?.ENG || n.links?.html?.eng || n.uri || `https://ted.europa.eu/en/notice/-/detail/${pubNum}`;
      const desc = n.description || n.summary || title;
      const country = firstText(n['buyer-country'] || n['place-of-performance']) || n.placeOfPerformance?.country || n.country || 'Unknown';
      const budget = n.estimatedValueAmount ? parseFloat(n.estimatedValueAmount) : null;
      const pubDate = sourceDate(firstText(n['publication-date']) || n.publicationDate);

      return {
        sourcePlatform: 'ted_europa',
        sourceUrl: link,
        externalId: String(pubNum),
        projectTitle: sanitizeHtml(title),
        rawRequirement: desc,
        sanitizedDescription: sanitizeHtml(desc).slice(0, 2000),
        country,
        isBudgetDisclosed: budget !== null,
        disclosedBudget: budget,
        estimatedBudgetMin: budget ? budget * 0.85 : 5000,
        estimatedBudgetMax: budget ? budget * 1.5 : 25000,
        currency: n.estimatedValueCurrency || 'EUR',
        serviceCategory: 'Public IT Procurement & Custom Engineering',
        sourcePublishedAt: pubDate,
        clientName: n.buyerName || null,
        companyName: n.buyerName || null,
        contactEmail: n.contactEmail || null,
        contactUrl: link,
      };
    });
  } catch (err) {
    throw new Error('TED source failed: ' + err.message);
  }
}

/**
 * 2.2 Global Public Procurement & RFPs: SAM.gov Open API
 * Developer API querying solicitations in NAICS code 541511.
 */
export async function fetchSamGovSolicitations({
  apiKey = process.env.SAM_GOV_API_KEY,
  fetchImpl = fetch,
  timeoutMs = 15000,
  limit = 10,
} = {}) {
  try {
    if (!apiKey) {
      // Zero-API mode: return empty without error if no API key is provisioned
      return [];
    }
    const formatDate = d => `${String(d.getUTCMonth()+1).padStart(2,'0')}/${String(d.getUTCDate()).padStart(2,'0')}/${d.getUTCFullYear()}`;
    const params = new URLSearchParams({ api_key: apiKey, ncode: '541511', limit: String(limit), postedFrom: formatDate(new Date(Date.now()-7*86400000)), postedTo: formatDate(new Date()) });
    const endpoint = `https://api.sam.gov/prod/opportunities/v2/search?${params}`;

    const res = await fetchImpl(endpoint, {
      headers: { 'User-Agent': 'TanzLeadAI-Aggregator/2.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      console.warn(`[foreign-deals] SAM.gov API returned status ${res.status}`);
      throw new Error(`SAM.gov HTTP ${res.status}`);
    }

    const json = await res.json();
    const opps = (json.opportunitiesData || []).filter(o => o.active !== 'No' && (!o.responseDeadLine || new Date(o.responseDeadLine) > new Date()));
    return opps.map((o) => {
      const title = o.title || 'Federal IT Solicitations NAICS 541511';
      const link = o.uiLink || `https://sam.gov/opp/${o.noticeId}/view`;
      const desc = o.description || o.synopsis || title;
      const pubDate = sourceDate(o.postedDate);

      return {
        sourcePlatform: 'sam_gov',
        sourceUrl: link,
        externalId: String(o.noticeId || o.solicitationNumber || ''),
        projectTitle: sanitizeHtml(title),
        rawRequirement: desc,
        sanitizedDescription: sanitizeHtml(desc).slice(0, 2000),
        country: 'United States',
        isBudgetDisclosed: false,
        disclosedBudget: null,
        estimatedBudgetMin: 15000,
        estimatedBudgetMax: 80000,
        currency: 'USD',
        serviceCategory: 'Government Contract / Custom Software',
        sourcePublishedAt: pubDate,
        clientName: o.department || 'US Federal Agency',
        companyName: o.agency || o.office || null,
        contactEmail: o.pointOfContact?.[0]?.email || null,
        contactUrl: link,
      };
    });
  } catch (err) {
    throw new Error('SAM.gov source failed: ' + err.message);
  }
}


