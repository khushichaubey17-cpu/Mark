import { chromium } from 'playwright-core';
import { publicFetch } from '../publicFetch.js';

// Optional application renderer, not a development/browser-control tool.
// Requires an operator-installed Chromium binary. Never used for CAPTCHA pages.
export async function renderPublicPage(url, active = async () => true) {
  if (!process.env.PLAYWRIGHT_EXECUTABLE_PATH)
    throw new Error('Local Chromium is not configured.');
  const origin = new URL(url).origin;
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    headless: true,
    chromiumSandbox: true,
    args: ['--disable-background-networking', '--disable-extensions'],
  });
  let requests = 0;
  try {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await context.route('**/*', async (route) => {
      const r = route.request();
      if (
        !(await active()) ||
        ++requests > 25 ||
        r.method() !== 'GET' ||
        !['document', 'script', 'stylesheet', 'xhr', 'fetch'].includes(
          r.resourceType(),
        )
      )
        return route.abort();
      try {
        if (new URL(r.url()).origin !== origin) return route.abort();
        const page = await publicFetch(r.url(), { maxBytes: 600000 });
        await route.fulfill({
          status: page.status,
          contentType: page.headers['content-type'] || 'text/plain',
          body: page.text,
        });
      } catch {
        await route.abort();
      }
    });
    const page = await context.newPage();
    await page.routeWebSocket('**/*', (socket) => socket.close());
    page.setDefaultTimeout(15000);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page
      .waitForLoadState('networkidle', { timeout: 3000 })
      .catch(() => {});
    return { text: (await page.content()).slice(0, 1048576), billedUnits: 1 };
  } finally {
    await browser.close();
  }
}
