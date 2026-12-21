import type { BrowserContext, Page, Worker } from '@playwright/test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BASE_SCRIPTS, expect, startServer, test } from './fixtures.ts';

/**
 * One local server plays every host (see TEST_HOSTS); `hits` records which host/path pairs the
 * browser actually requested, so "blocked" means the request never left the browser.
 */
const hits: string[] = [];
let port = 0;
const host = (name: string) => `http://${name}:${port}`;

const PAGE = () => `<!doctype html><title>adblock</title>
<div class="adsbygoogle-box">EASYLIST</div>
<div class="nexus-generic-ad">CUSTOM</div>
<div class="card">Sponsorlu içerik</div><div class="card">Haber</div>
<div class="user-list-ad">USERLIST</div>
<div class="keep">KEEP</div>
<a id="pop" href="${host('popup.nexus-test.example')}/landing" target="_blank">pop</a>
<a id="fine" href="${host('fine.nexus-test.example')}/page" target="_blank">fine</a>`;

// A wall that shows a while after load, as real ones do: box, backdrop, scroll lock, blur.
const WALL = `<!doctype html><title>wall</title>
<style>body{overflow:hidden;margin:0} main{filter:blur(6px);height:3000px}</style>
<main>ARTICLE</main>
<script>setTimeout(() => {
  document.body.insertAdjacentHTML('beforeend',
    '<div id="shade" style="position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:9998"></div>' +
    '<div id="wall" style="position:fixed;top:30%;left:30%;width:40%;height:40%;background:#fff;z-index:9999">' +
    "<b>You're using an ad blocker.</b><p>To view this video, please disable your ad blocker for our site.</p></div>");
}, 500);</script>`;

const USER_LIST = `! Title: AX e2e list
||userlist.nexus-test.example^
##.user-list-ad`;

function handle(req: IncomingMessage, res: ServerResponse) {
  const hostname = (req.headers.host ?? '').split(':')[0] ?? '';
  hits.push(`${hostname}${req.url ?? ''}`);
  if (req.url === '/list.txt') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(USER_LIST);
  } else if (req.url === '/wall') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(WALL);
  } else if (req.url === '/player') {
    // An embedded player whose ad script, from the ad site itself, opens that site on a click.
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><style>body{margin:0}video,#ui{position:absolute;inset:0;width:100%;height:100%}#ui{cursor:pointer}</style>
<video></video><div id="ui"></div><script src="http://tube.nexus-third.example:${port}/p.js"></script>`);
  } else if (req.url === '/p.js') {
    res.writeHead(200, { 'content-type': 'application/javascript' });
    res.end(`document.addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = 'http://tube.nexus-third.example:' + location.port + '/landing';
  a.target = '_blank';
  a.click();
});`);
  } else if (req.url === '/' || req.url === '/page' || req.url === '/landing') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PAGE());
  } else {
    res.writeHead(200, { 'content-type': 'application/javascript' });
    res.end('window.__loaded = (window.__loaded || 0) + 1;');
  }
}

let server: Awaited<ReturnType<typeof startServer>>['server'];
test.beforeAll(async () => {
  ({ server, port } = await startServer(handle));
});
test.afterAll(() => server.close());
test.beforeEach(() => {
  hits.length = 0;
});

/** Loads `url` as a script from the page; resolves to 'load' or 'error'. */
const loadScript = (page: Page, url: string) =>
  page.evaluate(
    (src) =>
      new Promise<string>((done) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => done('load');
        s.onerror = () => done('error');
        document.head.append(s);
      }),
    url,
  );

const hit = (prefix: string) => hits.some((h) => h.startsWith(prefix));

async function dashboard(context: BrowserContext, extensionId: string) {
  const dash = await context.newPage();
  await dash.goto(`chrome-extension://${extensionId}/dashboard.html#lists`);
  await expect(dash.getByRole('heading', { name: 'Filtre listeleri' })).toBeVisible();
  return dash;
}

async function saveCustom(dash: Page, text: string) {
  await dash.goto(`${dash.url().replace(/#.*$/, '')}#advanced`);
  await dash.getByLabel('Özel kurallar').fill(text);
  await dash.getByRole('button', { name: 'Kaydet' }).click();
}

/** Waits until onInstalled has registered the content script, then opens the test site. */
const openPage = async (context: BrowserContext, worker: Worker) => {
  // A paused site adds its own; the others must all be there.
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).map((c) => c.id),
      ),
    )
    .toEqual(expect.arrayContaining(BASE_SCRIPTS));
  const page = await context.newPage();
  await page.goto(`${host('site.nexus-test.example')}/`);
  return page;
};

test('a click does not open a third-party ad tab, and the link under the cursor still can', async ({
  context,
  worker,
}) => {
  const page = await openPage(context, worker);
  const ad = `${host('ads.nexus-other.example')}/ad`;
  await page.evaluate((url) => {
    document.addEventListener('click', () => window.open(url));
  }, ad);
  const before = context.pages().length;
  await page.click('.keep');
  await page.waitForTimeout(600);
  expect(context.pages().filter((p) => !p.isClosed())).toHaveLength(before);

  await page.evaluate((url) => {
    document.addEventListener('click', () => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      frame.contentWindow?.open(url, '_blank');
    });
  }, ad);
  await page.click('.keep');
  await page.waitForTimeout(600);
  expect(context.pages().filter((p) => !p.isClosed())).toHaveLength(before);

  await page.evaluate(
    (url) => {
      const a = document.createElement('a');
      a.href = url;
      a.id = 'real-out';
      a.textContent = 'out';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        window.open(a.href);
      });
      document.body.append(a);
    },
    `${host('fine.nexus-third.example')}/page`,
  );
  const opened = context.waitForEvent('page');
  await page.click('#real-out');
  const fine = await opened;
  await fine.waitForLoadState();
  expect(new URL(fine.url()).hostname).toBe('fine.nexus-third.example');
  await fine.close();

  await page.evaluate((url) => {
    const a = document.createElement('a');
    a.href = url;
    a.id = 'cover';
    a.style.cssText = 'position:fixed;inset:0;z-index:999999';
    document.body.append(a);
  }, ad);
  await page.mouse.click(20, 20);
  await page.waitForTimeout(600);
  expect(context.pages().filter((p) => !p.isClosed())).toHaveLength(before);
});

test('after a link opens in a new tab, a script cannot send the tab left behind to an ad', async ({
  context,
  worker,
}) => {
  const page = await openPage(context, worker);
  const ad = `${host('ads.nexus-other.example')}/landing`;
  const site = page.url();
  // Each way pages do it: a script redirect, a replace on a timer, a meta refresh, a form post.
  const redirects = [
    `location.href = ${JSON.stringify(ad)}`,
    `setTimeout(() => location.replace(${JSON.stringify(ad)}), 400)`,
    `document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="refresh" content="0;url=${ad}">')`,
    `const f = document.createElement('form'); f.method = 'post'; f.action = ${JSON.stringify(ad)}; document.body.append(f); setTimeout(() => f.submit(), 300)`,
  ];
  for (const redirect of redirects) {
    // Run as the page's own inline script, inside the click.
    await page.evaluate((code) => {
      const run = () => {
        const s = document.createElement('script');
        s.textContent = code;
        document.body.append(s);
      };
      document.getElementById('fine')?.addEventListener('click', run, { once: true });
    }, redirect);
    const opened = context.waitForEvent('page');
    await page.click('#fine');
    const fine = await opened;
    await fine.waitForLoadState();
    expect(new URL(fine.url()).hostname).toBe('fine.nexus-test.example');
    await fine.close();
    await page.waitForTimeout(1200);
    expect(page.url(), redirect).toBe(site);
  }

  // Right after a new tab, the user's own click on a link in the tab left behind still works.
  const next = await openPage(context, worker);
  await next.evaluate(
    (url) => {
      const a = document.createElement('a');
      a.href = url;
      a.id = 'here';
      a.textContent = 'here';
      document.body.append(a);
    },
    `${host('fine.nexus-third.example')}/page`,
  );
  const opened = context.waitForEvent('page');
  await next.click('#fine');
  await (await opened).close();
  await next.click('#here');
  await next.waitForURL(/fine\.nexus-third\.example/);
});

test('a script cannot send its own tab to an ad without opening one, and two reloads are noticed', async ({
  context,
  extensionId,
  worker,
}) => {
  const page = await openPage(context, worker);
  const site = page.url();
  // No list blocks it; its address is a pop-under's.
  const ad = `${host('www.nexus-third.example')}/go?zone_id=1&click_id=2`;
  const redirect = () =>
    page.evaluate((url) => {
      const s = document.createElement('script');
      s.textContent = `setTimeout(() => { location.href = ${JSON.stringify(url)}; }, 200)`;
      document.body.append(s);
    }, ad);
  // The ad may open before the worker hears of it, as when it has to wake up first.
  await worker.evaluate(() => {
    setTimeout(() => {
      const until = Date.now() + 1200;
      while (Date.now() < until);
    }, 50);
  });
  await redirect();
  await page.waitForTimeout(3000);
  expect(page.url()).toBe(site);
  await redirect();
  await page.waitForTimeout(1500);
  expect(page.url()).toBe(site);

  // Reloading twice in a row is how people say a page does not work.
  await page.reload();
  await page.reload();
  const dash = await dashboard(context, extensionId);
  const reloaded = () =>
    dash.evaluate(async () => {
      const [tab] = (await chrome.tabs.query({})).filter((t) => t.url?.includes('site.nexus'));
      const r = (await chrome.runtime.sendMessage({ type: 'tab/report', tabId: tab?.id })) as {
        data: { reloaded: boolean };
      };
      return r.data.reloaded;
    });
  await expect.poll(reloaded).toBe(true);
});

test('a click on an embedded player does not open the site of its ad script', async ({
  context,
  worker,
}) => {
  const page = await openPage(context, worker);
  await page.evaluate(
    (src) => {
      const f = document.createElement('iframe');
      f.src = src;
      f.style.cssText = 'width:640px;height:360px;border:0';
      document.body.prepend(f);
    },
    `${host('player.nexus-other.example')}/player`,
  );
  const frame = page.frameLocator('iframe').first();
  await frame.locator('#ui').waitFor();
  const before = context.pages().length;
  await frame.locator('#ui').click();
  await page.waitForTimeout(800);
  expect(context.pages().filter((p) => !p.isClosed())).toHaveLength(before);
});

test('a script cannot swap a clicked on-site link for another site in the same tab', async ({
  context,
  worker,
}) => {
  const page = await openPage(context, worker);
  const next = `${host('site.nexus-test.example')}/page`;
  await page.evaluate(
    ({ url, ad }) => {
      const a = document.createElement('a');
      a.href = url;
      a.id = 'next';
      a.textContent = 'next';
      a.addEventListener('click', () => setTimeout(() => location.assign(ad), 50));
      document.body.append(a);
    },
    { url: next, ad: `${host('ads.nexus-other.example')}/landing` },
  );
  await page.click('#next');
  await page.waitForTimeout(1500);
  expect(page.url()).toBe(next);
});

test('built-in rulesets are enabled and block a real tracker URL', async ({ context, worker }) => {
  // Switched on while the extension sets itself up.
  await expect
    .poll(async () =>
      (await worker.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets())).sort(),
    )
    .toEqual([
      'adguard-tr',
      'adguard-urltracking',
      'ax-compat',
      'brave-unbreak',
      'easylist',
      'easyprivacy',
      'pgl',
      'ublock',
      'ublock-badware',
      'ublock-privacy',
      'ublock-quick-fixes',
      'ublock-resource-abuse',
      'ublock-unbreak',
      'urlhaus',
    ]);
  const page = await openPage(context, worker);
  expect(await loadScript(page, `http://www.googletagmanager.com:${port}/gtm.js?id=GTM-X`)).toBe(
    'error',
  );
  expect(await loadScript(page, `${host('cdn.nexus-test.example')}/app.js`)).toBe('load');
  expect(hit('www.googletagmanager.com')).toBe(false);
  expect(hit('cdn.nexus-test.example/app.js')).toBe(true);
});

test('turning a list off in the dashboard lets its requests through', async ({
  context,
  extensionId,
  worker,
}) => {
  const dash = await dashboard(context, extensionId);
  const easyprivacy = dash.getByRole('switch', { name: /EasyPrivacy/ });
  const easylist = dash.getByRole('switch', { name: 'EasyList (Reklam)' });
  const ublock = dash.getByRole('switch', { name: /uBlock filters/ });
  const ublockPrivacy = dash.getByRole('switch', { name: /uBlock Privacy/ });
  const pgl = dash.getByRole('switch', { name: /Peter Lowe/ });
  for (const s of [easyprivacy, easylist, ublock, ublockPrivacy, pgl]) {
    await s.click();
    await expect(s).not.toBeChecked();
  }
  await expect
    .poll(async () =>
      (await worker.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets())).sort(),
    )
    .toEqual([
      'adguard-tr',
      'adguard-urltracking',
      'ax-compat',
      'brave-unbreak',
      'ublock-badware',
      'ublock-quick-fixes',
      'ublock-resource-abuse',
      'ublock-unbreak',
      'urlhaus',
    ]);
  const page = await openPage(context, worker);
  expect(await loadScript(page, `http://www.googletagmanager.com:${port}/gtm.js?id=GTM-X`)).toBe(
    'load',
  );
  await expect(page.locator('.adsbygoogle-box')).toBeVisible();

  await easyprivacy.click();
  await expect(easyprivacy).toBeChecked();
  await page.reload();
  expect(await loadScript(page, `http://www.googletagmanager.com:${port}/gtm.js?id=GTM-Y`)).toBe(
    'error',
  );
});

test('EasyList element hiding applies generic rules found in the page', async ({
  context,
  worker,
}) => {
  const page = await openPage(context, worker);
  await expect(page.locator('.adsbygoogle-box')).toBeHidden();
  await expect(page.locator('.keep')).toBeVisible();
});

test('custom network, $redirect, generic and procedural rules all take effect', async ({
  context,
  extensionId,
  worker,
}) => {
  const dash = await dashboard(context, extensionId);
  await saveCustom(
    dash,
    [
      '||blocked.nexus-test.example^',
      '||redir.nexus-test.example^$script,redirect=noopjs',
      '##.nexus-generic-ad',
      'site.nexus-test.example##.card:has-text(Sponsorlu)',
      'site.nexus-test.example##+js(set-constant, x, 1)',
    ].join('\n'),
  );
  await expect(dash.getByText('2 ağ kuralı, 2 gizleme kuralı etkin')).toBeVisible();
  await expect(
    dash.locator('.rejected', { hasText: 'yalnızca gömülü listelerden' }).last(),
  ).toBeVisible();

  const page = await openPage(context, worker);
  expect(await loadScript(page, `${host('blocked.nexus-test.example')}/a.js`)).toBe('error');
  // The surrogate loads in place of the real script, so pages depending on it keep running.
  expect(await loadScript(page, `${host('redir.nexus-test.example')}/x.js`)).toBe('load');
  expect(hit('blocked.nexus-test.example')).toBe(false);
  expect(hit('redir.nexus-test.example')).toBe(false);
  await expect(page.locator('.nexus-generic-ad')).toBeHidden();
  await expect(page.locator('.card', { hasText: 'Sponsorlu' })).toBeHidden();
  await expect(page.locator('.card', { hasText: 'Haber' })).toBeVisible();
});

test('a subscribed list blocks and hides until it is removed', async ({
  context,
  extensionId,
  worker,
}) => {
  const dash = await dashboard(context, extensionId);
  const listUrl = `http://127.0.0.1:${port}/list.txt`;
  await dash.getByLabel('Liste adresi').fill(listUrl);
  await dash.getByRole('button', { name: 'Ekle' }).click();
  await expect(dash.getByRole('switch', { name: listUrl })).toBeChecked();
  await expect(dash.getByText('1/1 ağ filtresi dönüştürüldü')).toBeVisible();

  const page = await openPage(context, worker);
  expect(await loadScript(page, `${host('userlist.nexus-test.example')}/t.js`)).toBe('error');
  await expect(page.locator('.user-list-ad')).toBeHidden();

  await dash.getByRole('button', { name: 'Kaldır' }).click();
  await expect(dash.getByText('Eklenmiş liste yok.')).toBeVisible();
  await page.reload();
  expect(await loadScript(page, `${host('userlist.nexus-test.example')}/t.js`)).toBe('load');
  await expect(page.locator('.user-list-ad')).toBeVisible();
});

test('popup guard closes tabs matching $popup and leaves others open', async ({
  context,
  extensionId,
  worker,
}) => {
  const dash = await dashboard(context, extensionId);
  await saveCustom(
    dash,
    '||popup.nexus-test.example^$popup\n||blockedpop.nexus-test.example^$document',
  );
  await expect(dash.getByText('2 ağ kuralı, 0 gizleme kuralı etkin')).toBeVisible();
  const page = await openPage(context, worker);

  // A tab the page opens to an address the rules block is closed, not left on an error page.
  const errorTab = context.waitForEvent('page');
  await page.evaluate((u) => void window.open(u), `${host('blockedpop.nexus-test.example')}/x`);
  const et = await errorTab;
  await expect.poll(() => et.isClosed(), { timeout: 10_000 }).toBe(true);

  const blocked = context.waitForEvent('page');
  await page.click('#pop');
  const popup = await blocked;
  await popup.waitForEvent('close', { timeout: 10_000 });

  const allowed = context.waitForEvent('page');
  await page.click('#fine');
  const fine = await allowed;
  await fine.waitForLoadState();
  await page.waitForTimeout(1000);
  expect(fine.isClosed()).toBe(false);
  expect(new URL(fine.url()).hostname).toBe('fine.nexus-test.example');

  for (const open of [
    () => page.click('#pop', { modifiers: ['ControlOrMeta'] }),
    () => page.click('#pop', { button: 'middle' }),
  ]) {
    const opened = context.waitForEvent('page');
    await open();
    const tab = await opened;
    await tab.waitForLoadState();
    await page.waitForTimeout(1500);
    expect(tab.isClosed()).toBe(false);
    await tab.close();
  }
});

test('the global switch lifts blocking from the built-in lists', async ({
  context,
  extensionId,
  worker,
}) => {
  const dash = await dashboard(context, extensionId);
  await dash.evaluate(() => chrome.runtime.sendMessage({ type: 'global/set', enabled: false }));
  const page = await context.newPage();
  await page.goto(`${host('site.nexus-test.example')}/`);
  expect(await loadScript(page, `http://www.googletagmanager.com:${port}/gtm.js?id=GTM-X`)).toBe(
    'load',
  );
  await dash.evaluate(() => chrome.runtime.sendMessage({ type: 'global/set', enabled: true }));
  const again = await openPage(context, worker);
  expect(await loadScript(again, `http://www.googletagmanager.com:${port}/gtm.js?id=GTM-Y`)).toBe(
    'error',
  );
});

test('pausing a site lifts network blocking there', async ({ context, extensionId, worker }) => {
  const dash = await dashboard(context, extensionId);
  await saveCustom(dash, '||blocked.nexus-test.example^');
  await expect(dash.getByText('1 ağ kuralı')).toBeVisible();
  await dash.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'site/setPaused',
      site: 'nexus-test.example',
      paused: true,
    }),
  );
  const page = await openPage(context, worker);
  expect(await loadScript(page, `${host('blocked.nexus-test.example')}/a.js`)).toBe('load');
  await expect(page.locator('.adsbygoogle-box')).toBeVisible();
});

test('the number on the icon counts each blocked address once per page', async ({
  context,
  extensionId,
  worker,
}) => {
  const dash = await dashboard(context, extensionId);
  await saveCustom(dash, '||blocked.nexus-test.example^');
  await expect(dash.getByText('1 ağ kuralı')).toBeVisible();
  const page = await openPage(context, worker);
  const badge = () =>
    worker.evaluate(async () => {
      const [tab] = (await chrome.tabs.query({})).filter((t) => t.url?.includes('site.nexus'));
      return chrome.action.getBadgeText({ tabId: tab?.id });
    });
  const blocked = async (file: string) =>
    expect(await loadScript(page, `${host('blocked.nexus-test.example')}/${file}`)).toBe('error');
  for (const f of ['a', 'b', 'c']) await blocked(`${f}.js`);
  await expect.poll(badge).toBe('3');
  // What made the number climb on sites without ads: one tracker asked again and again, and
  // measurements sent in the background.
  for (let i = 0; i < 5; i++) await blocked(`a.js?n=${i}`);
  await page.evaluate(async (tracker) => {
    for (let i = 0; i < 5; i++) await fetch(`${tracker}/log${i}`).catch(() => undefined);
  }, host('blocked.nexus-test.example'));
  await page.waitForTimeout(1000);
  expect(await badge()).toBe('3');
  // Like YouTube moving to the next video: same document, new address.
  await page.evaluate(() => history.pushState(null, '', '/next'));
  await expect.poll(badge).not.toBe('3');
  await blocked('d.js');
  await expect.poll(badge).toBe('1');
  // A fragment is no new page.
  await page.evaluate(() => history.pushState(null, '', '/next#part'));
  await blocked('e.js');
  await expect.poll(badge).toBe('2');
  await page.reload();
  await expect.poll(badge).toBe('');
  await blocked('a.js');
  await expect.poll(badge).toBe('1');
  await dash.evaluate(() => chrome.runtime.sendMessage({ type: 'badge/set', count: false }));
  await expect.poll(badge).toBe('');
});

test('a "disable your ad blocker" wall is taken down and the page scrolls again', async ({
  context,
  worker,
}) => {
  await openPage(context, worker);
  const page = await context.newPage();
  await page.goto(`${host('site.nexus-test.example')}/wall`);
  // Not just "not there yet": the wall came and was taken down.
  await expect(page.locator('#wall')).toHaveAttribute('data-ax-wall', '1');
  await expect(page.locator('#wall')).toBeHidden();
  await expect(page.locator('#shade')).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).overflowY))
    .not.toBe('hidden');
  await expect(page.locator('main')).toHaveCSS('filter', 'none');
});
