/**
 * Manual live check of the toolbar number (not part of CI: results depend on the network and the
 * region). Opens real sites in a throwaway Brave profile, signed out, scrolls for a minute and then
 * leaves the page alone, and prints how the number grew next to what was really blocked.
 * Usage: node e2e/badge-check.ts [extensionDir]
 */
import { rm } from 'node:fs/promises';
import { launchBrave, withOptionalGranted } from './fixtures.ts';

// Trendyol answers a headless browser with an error page, so it has to be checked by hand.
const SITES = [
  'https://gemini.google.com/app',
  'https://www.n11.com/',
  'https://www.hurriyet.com.tr/',
];
const SCROLL_STEPS = 6;
const IDLE_STEPS = 6;
const STEP_MS = 10_000;

// Reading the browser's own count needs the feedback permission, which users are not asked for.
const dir = await withOptionalGranted(process.argv[2]);
const { context, close } = await launchBrave([dir]);
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  // Let the first run register the content scripts before the first page.
  await new Promise((r) => setTimeout(r, 5_000));
  for (const site of SITES) {
    await worker.evaluate(() => {
      const g = globalThis as { seen?: string[]; watching?: boolean };
      g.seen = [];
      if (g.watching) return;
      g.watching = true;
      chrome.webRequest.onErrorOccurred.addListener(
        (d) => {
          if (d.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
          g.seen?.push(`${d.type} ${d.url.split(/[?#]/)[0]}`);
        },
        { urls: ['http://*/*', 'https://*/*'] },
      );
    });
    const page = await context.newPage();
    try {
      await page.goto(site, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    } catch (e) {
      console.log(`${site}  not measured: ${String(e).split('\n')[0]}`);
      await page.close();
      continue;
    }
    const origin = new URL(page.url()).origin;
    const badge = () =>
      worker.evaluate(async (o) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(o));
        return tab ? chrome.action.getBadgeText({ tabId: tab.id }) : '-';
      }, origin);
    const numbers: string[] = [];
    for (let i = 0; i < SCROLL_STEPS + IDLE_STEPS; i++) {
      if (i < SCROLL_STEPS) await page.mouse.wheel(0, 2_000);
      await page.waitForTimeout(STEP_MS);
      numbers.push(await badge());
    }
    const seen = await worker.evaluate(() => (globalThis as { seen?: string[] }).seen ?? []);
    const types: Record<string, { requests: number; unique: number }> = {};
    for (const s of seen) (types[s.split(' ')[0] ?? ''] ??= { requests: 0, unique: 0 }).requests++;
    for (const s of new Set(seen)) (types[s.split(' ')[0] ?? ''] ?? { unique: 0 }).unique++;
    console.log(
      `${origin}  ${numbers.slice(0, SCROLL_STEPS)} | idle ${numbers.slice(SCROLL_STEPS)}`,
    );
    console.log(' ', JSON.stringify(types));
    const repeats = new Map<string, number>();
    for (const s of seen) repeats.set(s, (repeats.get(s) ?? 0) + 1);
    for (const [s, n] of [...repeats].sort((a, b) => b[1] - a[1]).slice(0, 8))
      console.log(`  ${n}x ${s.slice(0, 140)}`);
    await page.close();
  }
} finally {
  await close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
}
