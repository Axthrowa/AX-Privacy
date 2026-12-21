/**
 * Manual live check of sign-in (not part of CI: results depend on the network and the region).
 * Opens real sign-in pages in throwaway Brave profiles without and with AX, presses each "Google /
 * Facebook / Apple" button and compares where it leads. Nothing is typed and nobody signs in.
 * Usage: node e2e/login-check.ts [url…]
 */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { EXTENSION_DIR, launchBrave } from './fixtures.ts';

const SITES = [
  'https://www.n11.com/giris-yap',
  'https://giris.hepsiburada.com/',
  'https://www.trendyol.com/giris',
  'https://www.ciceksepeti.com/giris',
  'https://www.boyner.com.tr/giris',
  'https://eksisozluk.com/giris',
  'https://www.yemeksepeti.com/login/new',
  'https://gemini.google.com/app',
  'https://www.notion.so/login',
  'https://www.figma.com/login',
  'https://soundcloud.com/signin',
  'https://www.dropbox.com/login',
  'https://www.canva.com/login',
  'https://medium.com/m/signin',
  'https://www.pinterest.com/login/',
  'https://stackoverflow.com/users/login',
  'https://www.reddit.com/login/',
  'https://www.udemy.com/join/login-popup/',
  'https://www.quora.com/',
  'https://www.duolingo.com/log-in',
  'https://www.dailymotion.com/signin',
  'https://www.deezer.com/login',
  'https://id.atlassian.com/login',
  'https://www.tiktok.com/login',
  'https://www.sporx.com/',
  'https://www.sozcu.com.tr/',
  'https://vimeo.com/log_in',
  'https://trello.com/login',
  'https://www.goodreads.com/user/sign_in',
  'https://www.imdb.com/registration/signin',
];
const PROVIDERS = ['google', 'facebook', 'apple'];
const SETTLE_MS = 6_000;
const AFTER_CLICK_MS = 5_000;
/** Sites checked at the same time; what differs is checked again on its own. */
const AT_ONCE = 4;

/** The sign-in button, also inside frames: Google draws its own in one. */
async function findButton(page: Page, provider: string): Promise<Locator | null> {
  for (const frame of page.frames()) {
    const own = frame.url().includes('accounts.google.com/gsi/button');
    if (own && provider !== 'google') continue;
    const found = own
      ? frame.locator('[role=button]')
      : frame
          .locator('button, a, [role=button], [role=link], input[type=submit]')
          .filter({ hasText: new RegExp(provider, 'i') })
          .or(frame.locator(`:is(button,a,[role=button])[aria-label*="${provider}" i]`));
    for (const el of await found.all().catch(() => [])) {
      const text = ((await el.textContent().catch(() => '')) ?? '').trim();
      if (text.length > 60 || /app store|google play|policy|gizlilik/i.test(text)) continue;
      if (await el.isVisible().catch(() => false)) return el;
    }
  }
  return null;
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : '') || url;

async function press(context: BrowserContext, url: string, provider: string): Promise<string> {
  const page = await context.newPage();
  const windows: Page[] = [];
  page.on('popup', (p) => windows.push(p));
  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    // Many shops refuse automated browsers; those have to be checked by hand.
    if (res && res.status() >= 400) return `error: HTTP ${res.status()}`;
    await page.waitForTimeout(SETTLE_MS);
    const fields = await page.locator('input[type=email],input[type=password]').count();
    const button = await findButton(page, provider);
    if (!button) return `no button (fields ${fields})`;
    const before = page.url();
    const clicked = await button.click({ timeout: 5_000 }).then(
      () => true,
      () => false,
    );
    if (!clicked) return 'button covered';
    await page.waitForTimeout(AFTER_CLICK_MS);
    const open = windows.filter((w) => !w.isClosed()).map((w) => hostOf(w.url()));
    const notice = await page.locator('ax-popup-toast').count();
    const moved = hostOf(page.url()) !== hostOf(before) ? ` page ${hostOf(page.url())}` : '';
    return `windows [${open.join(', ')}]${moved}${notice ? ' BLOCKED NOTICE' : ''}`;
  } catch (e) {
    return `error: ${String(e).split('\n')[0]?.slice(0, 90) ?? ''}`;
  } finally {
    await Promise.all([page, ...windows].map((p) => p.close().catch(() => undefined)));
  }
}

const sites = process.argv.length > 2 ? process.argv.slice(2) : SITES;
const plain = await launchBrave([]);
const ax = await launchBrave([EXTENSION_DIR]);
try {
  // Let the first run register the content scripts before the first page.
  await new Promise((r) => setTimeout(r, 8_000));
  const compare = async (url: string, provider: string) => {
    const [without, withAx] = await Promise.all([
      press(plain.context, url, provider),
      press(ax.context, url, provider),
    ]);
    return { url, provider, without, withAx, same: without === withAx };
  };
  type Result = Awaited<ReturnType<typeof compare>>;
  const print = (r: Result) => {
    const mark = r.without.startsWith('error') && r.withAx.startsWith('error') ? '--  ' : 'ok  ';
    console.log(
      `${r.same || mark === '--  ' ? mark : 'DIFF'} ${r.url} ${r.provider}: ${r.without}${r.same ? '' : `  |  AX: ${r.withAx}`}`,
    );
  };
  const again: Result[] = [];
  const queue = [...sites];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      for (const provider of PROVIDERS) {
        const r = await compare(url, provider);
        const failed = r.without.startsWith('error') && r.withAx.startsWith('error');
        if (r.same || failed) print(r);
        else again.push(r);
        if (failed) break;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  // Pages differ from one load to the next; only a difference seen twice counts.
  let wrong = 0;
  for (const { url, provider } of again) {
    const r = await compare(url, provider);
    if (!r.same) wrong++;
    print(r);
  }
  console.log(`${wrong} different`);
} finally {
  await Promise.all([plain.close(), ax.close()]);
}
