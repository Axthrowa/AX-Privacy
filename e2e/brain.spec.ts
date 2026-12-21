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
