import type { IncomingMessage, ServerResponse } from 'node:http';
import { expect, startServer, test } from './fixtures.ts';

// Three local sites show the same banner from one ad server that no list knows. AX-Brain hides it
// on each page, and after the third site it blocks the server itself. Nothing leaves the machine.
const SITES = ['www.nexus-test.example', 'www.nexus-other.example', 'www.nexus-third.example'];
const ADS = 'img.nexus-adsrv.example';
let port = 0;

const page = () => `<!doctype html><title>haber</title>
<main><h1>Haber</h1><p>${'Gündem haberleri burada. '.repeat(60)}</p></main>
<div class="ad-banner sponsored-ad" style="position:fixed;right:0;bottom:0;width:300px;height:250px;z-index:2147483647">
  <a href="http://${ADS}:${port}/click?clickid=1" target="_blank">
    <img src="http://${ADS}:${port}/banner.gif" width="300" height="250" alt="">
  </a>
  <button type="button">×</button>
</div>`;

const GIF = Buffer.from('R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function handle(req: IncomingMessage, res: ServerResponse) {
  if ((req.headers.host ?? '').startsWith(ADS)) {
    res.writeHead(200, { 'content-type': 'image/gif' });
    res.end(GIF);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(page());
}

test('AX-Brain learns to block an ad server whose banners it hid on three sites', async ({
  context,
  worker,
}) => {
  // The content scripts are registered on install; a page opened before that has none.
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).some((c) => c.id === 'brain-scan'),
      ),
    )
    .toBe(true);
  const { server, port: p } = await startServer(handle);
  port = p;
  const learned = () =>
    worker.evaluate(async () =>
      (await chrome.declarativeNetRequest.getDynamicRules()).some((r) =>
        r.condition.requestDomains?.includes('nexus-adsrv.example'),
      ),
    );
  try {
    for (const [i, site] of SITES.entries()) {
      const tab = await context.newPage();
      await tab.goto(`http://${site}:${port}/`);
      await expect(tab.locator('.ad-banner')).toBeHidden();
      await expect(tab.locator('main')).toBeVisible();
      // Left open: the report of the hide must reach the worker, as on a page someone reads.
      if (i < SITES.length - 1) expect(await learned()).toBe(false);
    }
    await expect.poll(learned, { timeout: 15_000 }).toBe(true);
    // A fourth page never loads the banner: the request is blocked before AX-Brain has to look.
    const tab = await context.newPage();
    const failed = tab.waitForEvent('requestfailed', (r) => r.url().includes(ADS));
    await tab.goto(`http://www.nexus-test.example:${port}/?again`);
    expect((await failed).failure()?.errorText).toContain('BLOCKED_BY_CLIENT');
  } finally {
    server.close();
  }
});

test('a page of a site seen before asks the worker nothing, until AX-Brain rests there', async ({
  context,
  extensionId,
  worker,
}) => {
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).some((c) => c.id === 'page-events'),
      ),
    )
    .toBe(true);
  // A sticky bar is reason enough for AX-Brain to look, on most sites; nothing here is an ad.
  const { server, port: p } = await startServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>n</title>
      <div class="bar" style="position:sticky;top:0;height:40px">Haberler</div>
      <main><h1>Haber</h1><p>${'metin '.repeat(200)}</p></main>`);
  });
  const url = `http://site.nexus-test.example:${p}/`;
  await worker.evaluate(() => {
    const seen: string[] = [];
    Object.assign(self, { asked: seen });
    chrome.runtime.onMessage.addListener((m: { type: string }, s) => {
      if (s.url?.includes('site.nexus-test')) seen.push(m.type);
    });
  });
  const asked = () => worker.evaluate(() => (self as { asked?: string[] }).asked?.splice(0) ?? []);
  const showAd = (tab: import('@playwright/test').Page) =>
    tab.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        `<div class="late" style="position:fixed;bottom:0;right:0;width:300px;height:250px;z-index:2147483647">
          <a href="http://ads.nexus-other.example/c?clickid=1" target="_blank">Reklam</a>
          <button type="button">×</button></div>`,
      );
    });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForTimeout(1500);
    expect(await asked()).toEqual(expect.arrayContaining(['brain/model', 'page/event']));
    await page.goto(`${url}next`);
    await page.waitForTimeout(1500);
    expect(await asked()).toEqual([]);
    // Answered from storage, AX-Brain still works.
    await showAd(page);
    await expect(page.locator('.late')).toBeHidden();

    const dash = await context.newPage();
    await dash.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await dash.evaluate(() =>
      chrome.storage.local.set({ axBrainPaused: { 'nexus-test.example': Date.now() + 60_000 } }),
    );
    await page.goto(`${url}third`);
    await showAd(page);
    await page.waitForTimeout(1500);
    await expect(page.locator('.late')).toBeVisible();
  } finally {
    server.close();
  }
});

test('an ad picked on one site is hidden on other sites, never on its own site or as a text link', async ({
  context,
  extensionId,
  worker,
}) => {
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).some((c) => c.id === 'brain-scan'),
      ),
    )
    .toBe(true);
  // Plain markup with no ad words: nothing hides it until the user picks it once.
  const AD = 'http://go.nexus-third.example';
  const { server, port: p } = await startServer((req, res) => {
    if (req.url?.endsWith('.gif')) {
      res.writeHead(200, { 'content-type': 'image/gif' });
      res.end(GIF);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>dizi</title>
<main><h1>Bölüm</h1><p>${'Bölüm özeti burada. '.repeat(40)}</p>
<p><a id="text" href="${AD}:${p}/hakkinda">Bu sitenin hakkında yazısı</a></p>
<p>${'Oyuncular ve konu. '.repeat(20)}<a id="banner" href="${AD}:${p}/kampanya"><img src="/b.gif" width="260" height="120" alt=""></a>${' Yorumlar. '.repeat(20)}</p></main>`);
  });
  const url = (host: string) => `http://${host}:${p}/`;
  try {
    const other = await context.newPage();
    await other.goto(url('www.nexus-other.example'));
    // AX-Brain has looked at the page by then; nothing in it says ad.
    await other.waitForTimeout(1500);
    await expect(other.locator('#banner')).toBeVisible();

    const a = await context.newPage();
    await a.goto(url('www.nexus-test.example'));
    const ui = await context.newPage();
    await ui.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await ui.evaluate(async (u) => {
      const [tab] = await chrome.tabs.query({ url: u });
      await chrome.runtime.sendMessage({ type: 'picker/start', tabId: tab?.id });
    }, url('www.nexus-test.example'));
    await a.bringToFront();
    await expect(a.getByRole('dialog', { name: 'Öğe gizleme' })).toBeVisible();
    const box = await a.locator('#banner img').boundingBox();
    if (!box) throw new Error('no banner');
    await a.mouse.move(box.x + 10, box.y + 10);
    await a.mouse.down();
    await a.mouse.up();
    await a.getByRole('button', { name: 'Bu sitede gizle' }).click();
    await expect(a.locator('#banner')).toBeHidden();
    await expect
      .poll(() =>
        worker.evaluate(async () => {
          const stored = (await chrome.storage.local.get('axPickedAds')).axPickedAds as
            { domain: string }[] | undefined;
          return stored?.map((s) => s.domain);
        }),
      )
      .toEqual(['nexus-third.example']);

    // Another site: the banner going there is hidden, the text link stays, and so does the page.
    await other.goto(url('www.nexus-other.example'));
    await expect(other.locator('#banner')).toBeHidden();
    await expect(other.locator('#text')).toBeVisible();
    await expect(other.locator('main')).toBeVisible();
    // The advertiser's own site links to itself.
    const own = await context.newPage();
    await own.goto(url('www.nexus-third.example'));
    await expect(own.locator('#banner')).toBeVisible();

    // Forgotten from the dashboard: shown again.
    await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'brain/forgetPicked' }));
    await other.goto(url('www.nexus-other.example'));
    await expect(other.locator('#banner')).toBeVisible();
  } finally {
    server.close();
  }
});
