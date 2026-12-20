import type { BrowserContext, Page, Worker } from '@playwright/test';
import { expect, startServer, test } from './fixtures.ts';

const SITE = 'www.nexus-test.example';

/** Scripts and rules are in place only once the first setup has finished. */
const setUpDone = (worker: Worker) =>
  expect
    .poll(() =>
      worker.evaluate(
        async () => (await chrome.storage.local.get('appliedVersion')).appliedVersion,
      ),
    )
    .toBeTruthy();

/**
 * A shop whose own code comes from a CDN with another name, plus a sign-in SDK from a third site.
 * Every window goes to an identity provider no list knows.
 */
async function startShop() {
  const { port, server } = await startServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0] ?? '';
    const reply = (type: string, body: string) => {
      res.writeHead(200, { 'content-type': type });
      res.end(body);
    };
    const on = (id: string, code: string) =>
      `document.getElementById('${id}').addEventListener('click', () => { ${code} });`;
    const idp = `http://id.nexus-other.example:${port}`;
    if (req.url === '/main.css') return reply('text/css', 'button{padding:8px}');
    // The shop's own code; its host serves the stylesheet too.
    if (req.url === '/app.js')
      return reply('text/javascript', on('own-cdn', `window.open('${idp}/start')`));
    if (req.url === '/sdk.js') {
      return reply(
        'text/javascript',
        on(
          'oauth',
          `window.open('${idp}/oauth2/authorize?client_id=1&redirect_uri=x&ux_mode=popup')`,
        ) +
          on(
            'login-path',
            `window.open('${idp}/login?display=popup', 'w', 'width=500,height=600')`,
          ) +
          on(
            'blank',
            `const w = window.open('', 'w', 'width=500,height=600');
             setTimeout(() => { w.location.href = '${idp}/start'; }, 200);`,
          ) +
          on(
            'saml',
            `const f = document.createElement('form');
             f.action = '${idp}/saml2/post'; f.target = '_blank'; f.method = 'post';
             document.body.append(f); f.submit();`,
          ) +
          on('modal-button', `window.open('${idp}/start')`) +
          on('unknown', `window.open('${idp}/start')`) +
          on('space', `window.open('${idp}/start')`),
      );
    }
    if (host !== SITE) return reply('text/html', '<title>id</title>');
    return reply(
      'text/html',
      `<!doctype html><meta charset="utf-8"><title>shop</title>
       <link rel="stylesheet" href="http://cdn.nexus-third.example:${port}/main.css">
       <button id="own-cdn">Hesap</button>
       <button id="oauth">Hesap</button>
       <button id="login-path">Hesap</button>
       <button id="blank">Giriş Yap</button>
       <button id="saml">Kurumsal</button>
       <button id="unknown">Devam</button>
       <p id="space">text</p><input id="password" type="password">
       <div style="position:fixed;inset:120px 0 0 0;background:#fff">
         <input type="email"><button id="modal-button">Google ile devam et</button></div>
       <script src="http://cdn.nexus-third.example:${port}/app.js"></script>
       <script src="http://sdk.nexus-adsrv.example:${port}/sdk.js"></script>`,
    );
  });
  return { url: `http://${SITE}:${port}/`, server };
}

/** Windows still open a moment after the click: the background guard closes late. */
async function opened(context: BrowserContext, p: Page, selector: string): Promise<string[]> {
  const before = new Set(context.pages());
  await p.click(selector);
  await p.waitForTimeout(900);
  const fresh = context.pages().filter((t) => !before.has(t));
  const urls = fresh.map((t) => new URL(t.url()).pathname);
  await Promise.all(fresh.map((t) => t.close()));
  return urls;
}

const toast = (p: Page) => p.locator('ax-popup-toast');

test('sign-in windows open, whoever opens them', async ({ context, worker }) => {
  await setUpDone(worker);
  const { url, server } = await startShop();
  const p = await context.newPage();
  await p.goto(url);
  const result: Record<string, string[]> = {};
  for (const id of ['own-cdn', 'oauth', 'login-path', 'blank', 'saml', 'modal-button'])
    result[id] = await opened(context, p, `#${id}`);
  expect(result).toEqual({
    'own-cdn': ['/start'],
    oauth: ['/oauth2/authorize'],
    'login-path': ['/login'],
    blank: ['/start'],
    saml: ['/saml2/post'],
    'modal-button': ['/start'],
  });
  await expect(toast(p)).toHaveCount(0);
  server.close();
});

test('a blocked window is announced, and allowing the site opens it from then on', async ({
  context,
  worker,
}) => {
  await setUpDone(worker);
  const { url, server } = await startShop();
  const p = await context.newPage();
  await p.goto(url);
  expect(await opened(context, p, '#unknown')).toEqual([]);
  await expect(toast(p)).toHaveCount(1);
  // The page's own script cannot press the buttons or reach into the notice.
  expect(await p.evaluate(() => document.querySelector('ax-popup-toast')?.shadowRoot)).toBeNull();

  // The notice's root is closed, so its buttons are clicked by place: "Open" is the first.
  const box = (await toast(p).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const button = { x: box.x + 30, y: box.y + box.height - 26 };
  const before = new Set(context.pages());
  await p.mouse.click(button.x, button.y);
  await p.waitForTimeout(900);
  const fresh = context.pages().filter((t) => !before.has(t));
  expect(fresh.map((t) => new URL(t.url()).pathname)).toEqual(['/start']);
  await Promise.all(fresh.map((t) => t.close()));

  // The second button: allow on this site and reload.
  expect(await opened(context, p, '#unknown')).toEqual([]);
  await expect(toast(p)).toHaveCount(1);
  const again = (await toast(p).boundingBox()) ?? box;
  const reloaded = p.waitForEvent('load');
  await p.mouse.click(again.x + 120, again.y + again.height - 26);
  await reloaded;
  expect(
    await worker.evaluate(
      async () =>
        ((await chrome.storage.local.get('settings')).settings as { popupAllow: string[] })
          .popupAllow,
    ),
  ).toEqual(['nexus-test.example']);
  expect(await opened(context, p, '#unknown')).toEqual(['/start']);
  server.close();
});

test('while the user signs in, the next buttons may open windows; empty space still may not', async ({
  context,
  worker,
}) => {
  await setUpDone(worker);
  const { url, server } = await startShop();
  const p = await context.newPage();
  await p.goto(url);
  expect(await opened(context, p, '#unknown')).toEqual([]);
  expect(await opened(context, p, '#blank')).toEqual(['/start']);
  expect(await opened(context, p, '#unknown')).toEqual(['/start']);
  expect(await opened(context, p, '#space')).toEqual([]);

  await p.reload();
  expect(await opened(context, p, '#unknown')).toEqual([]);
  await p.locator('#password').pressSequentially('x');
  expect(await opened(context, p, '#unknown')).toEqual(['/start']);
  expect(await opened(context, p, '#space')).toEqual([]);
  server.close();
});

test('opening a blocked window twice allows the site, and that can be undone', async ({
  context,
  worker,
}) => {
  await setUpDone(worker);
  const { url, server } = await startShop();
  const p = await context.newPage();
  await p.goto(url);
  const allowed = () =>
    worker.evaluate(
      async () =>
        ((await chrome.storage.local.get('settings')).settings as { popupAllow: string[] })
          .popupAllow,
    );
  /** The notice's root is closed, so its first button is clicked by place. */
  const first = async () => {
    const box = (await toast(p).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    await p.mouse.click(box.x + 30, box.y + box.height - 26);
  };
  for (const after of [[], ['nexus-test.example']]) {
    expect(await opened(context, p, '#unknown')).toEqual([]);
    const tab = context.waitForEvent('page');
    await first();
    await (await tab).close();
    await expect.poll(allowed).toEqual(after);
  }
  await p.bringToFront();
  await expect(toast(p)).toHaveCount(1);
  await first();
  await expect.poll(allowed).toEqual([]);
  server.close();
});
