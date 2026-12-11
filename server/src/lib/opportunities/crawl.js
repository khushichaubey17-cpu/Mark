import { BasicCrawler } from '@crawlee/basic';
import { Configuration, RequestList } from '@crawlee/core';
import { load } from 'cheerio';
import robotsParser from 'robots-parser';
import { publicFetch } from '../publicFetch.js';
import { analyzeHtml } from '../websiteAudit.js';
import { normalizeSourceUrl } from './config.js';

export function extractPage(html, url) {
  const $ = load(html);
  const contactLinks = $('a[href]')
    .toArray()
    .flatMap((a) => {
      const href = $(a).attr('href');
      try {
        const u = new URL(href, url);
        return u.origin === new URL(url).origin &&
          /contact|about|team|book/i.test(u.pathname)
          ? [u.href]
          : [];
      } catch {
        return [];
      }
    });
  const emails = $('a[href^="mailto:"]')
    .toArray()
    .map((a) => ($(a).attr('href') || '').slice(7).split('?')[0])
    .filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))
    .slice(0, 5);
  const phones = $('a[href^="tel:"]')
    .toArray()
    .map((a) => ($(a).attr('href') || '').slice(4))
    .filter((x) => /^[+()\d\s.-]{6,30}$/.test(x))
    .slice(0, 5);
  const title = $('title').first().text().trim();
  const publishedDates = [
    ...$(
      'meta[property="article:published_time"],meta[name="date"],meta[itemprop="datePublished"],time[datetime]',
    )
      .toArray()
      .map((e) => $(e).attr('content') || $(e).attr('datetime')),
  ];
  for (const tag of $('script[type="application/ld+json"]').toArray()) {
    try {
      const visit = (value) => {
        if (!value || typeof value !== 'object') return;
        if (value.datePublished) publishedDates.push(value.datePublished);
        for (const v of Object.values(value))
          if (v && typeof v === 'object')
            Array.isArray(v) ? v.forEach(visit) : visit(v);
      };
      visit(JSON.parse($(tag).text()));
    } catch {
      /* Malformed publisher metadata is unknown. */
    }
  }
  $('script,style,noscript,svg,nav,footer').remove();
  const text = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 10000);
  const challenge =
    /verify (you are|you're) human|checking your browser|cf-chl-|g-recaptcha|hcaptcha|access denied|captcha challenge/i.test(
      html,
    );
  return {
    url,
    title,
    text,
    publishedDates: [
      ...new Set(publishedDates.filter((x) => Number.isFinite(Date.parse(x)))),
    ].slice(0, 8),
    contactLinks: [...new Set(contactLinks)].slice(0, 3),
    emails: [...new Set(emails)],
    phones: [...new Set(phones)],
    status:
      challenge && text.length < 2000
        ? 'blocked'
        : text.length < 150
          ? 'needs_javascript'
          : 'ok',
    audit: challenge
      ? null
      : analyzeHtml(html, { host: new URL(url).hostname }),
  };
}

// Crawlee owns request orchestration; all network I/O remains in the DNS-pinned
// public fetch transport. No browser control or CAPTCHA solving is performed.
export async function crawlCompany(
  url,
  { maxPages = 2, active = async () => true, fallback, render, extract } = {},
) {
  url = normalizeSourceUrl(url);
  if (!url)
    return {
      status: 'unavailable',
      pages: [],
      reason: 'No valid public website.',
    };
  let robots;
  try {
    const robotsUrl = new URL('/robots.txt', url).href;
    const result = await publicFetch(robotsUrl, { maxBytes: 100000 });
    if ([401, 403, 429].includes(result.status) || result.status >= 500)
      return {
        status: 'blocked',
        pages: [],
        reason: 'Robots policy could not be established.',
      };
    robots = robotsParser(robotsUrl, result.status === 200 ? result.text : '');
  } catch {
    return {
      status: 'blocked',
      pages: [],
      reason: 'Robots policy unavailable; skipped rather than bypassing.',
    };
  }
  const pages = [],
    pending = [url],
    visited = new Set();
  // Each bounded wave has isolated in-memory Crawlee storage, never a shared
  // default queue that could mix tenants or resurrect an old crawl after restart.
  while (pending.length && pages.length < maxPages && (await active())) {
    const target = pending.shift();
    if (visited.has(target)) continue;
    visited.add(target);
    if (robots.isAllowed(target, 'LegionLeadResearch') === false) {
      pages.push({
        url: target,
        status: 'blocked',
        reason: 'Disallowed by robots.txt',
      });
      continue;
    }
    const requestList = await RequestList.open(null, [target]);
    const crawler = new BasicCrawler(
      {
        requestList,
        maxConcurrency: 1,
        maxRequestRetries: 0,
        maxRequestsPerCrawl: 1,
        requestHandlerTimeoutSecs: 70,
        async requestHandler() {
          if (!(await active())) return;
          const r = await publicFetch(target);
          let page =
            r.status >= 200 && r.status < 300
              ? extractPage(r.text, r.url)
              : { url: r.url, status: 'blocked', reason: `HTTP ${r.status}` };
          if (
            page.status === 'needs_javascript' &&
            render &&
            (await active())
          ) {
            const html = await render(target);
            if (html) page = extractPage(html, target);
          }
          if (page.status !== 'ok' && fallback && (await active())) {
            const managed = await fallback(target);
            if (managed) page = extractPage(managed, target);
          }
          if (page.status === 'ok' && extract && (await active())) {
            const extra = await extract(page.url);
            if (extra) page.text = String(extra).slice(0, 12000);
          }
          pages.push(page);
          if (new URL(page.url).origin === new URL(url).origin)
            pending.push(...(page.contactLinks || []));
        },
        async failedRequestHandler() {
          pages.push({
            url: target,
            status: 'unavailable',
            reason: 'Public fetch failed or timed out.',
          });
        },
      },
      new Configuration({ persistStorage: false, purgeOnStart: false }),
    );
    await crawler.run();
  }
  return {
    status: pages.some((p) => p.status === 'ok')
      ? 'ok'
      : pages[0]?.status || 'unavailable',
    pages,
    fetchedAt: new Date().toISOString(),
  };
}
