import { expect, startServer, test } from './fixtures.ts';

const layer = (id: string, z: number, body: string, style = '') =>
  `<div id="${id}" style="position:fixed;left:40px;top:${z}px;width:420px;height:90px;z-index:99999;
    background:#fff;${style}">${body}<button type="button" aria-label="close">×</button></div>`;

const PAGE = `<!doctype html><meta charset="utf-8"><title>shop</title><div id="app">
<main><h1>Mağaza</h1><p>${'Ürün açıklaması burada. '.repeat(60)}</p></main>
${layer('social', 0, '<p>Devam etmek için seçin</p><button>Google ile devam et</button>')}
${layer('phone', 100, '<p>Devam etmek için numaranız</p><input type="tel">')}
${layer('bet', 200, '<p>Devam etmek için tıkla</p><a href="http://bet.nexus-other.example/">Giriş yap</a>')}
<button id="login" style="position:fixed;left:500px;top:0">Giriş Yap</button>
<button id="other" style="position:fixed;left:500px;top:60px">Ürünler</button>
</div>
<script>
  const open = (id) => {
    const d = document.createElement('div');
    d.id = id;
    d.style.cssText = 'position:fixed;left:40px;top:' + (id === 'qr' ? 300 : 400) +
      'px;width:420px;height:90px;z-index:99999;background:#fff';
    d.innerHTML = '<p>Devam etmek için kodu okutun</p><button aria-label="close">×</button>';
    document.getElementById('app').append(d);
  };
  document.getElementById('login').onclick = () => {
    // Many sites mark their whole page while a dialog is open.
    document.getElementById('app').className = 'dialog-open';
    setTimeout(open, 300, 'qr');
    setTimeout(open, 4000, 'late');
  };
  document.getElementById('other').onclick = () => setTimeout(open, 300, 'trap');
</script>`;

// An app draws its menu first and its content later, as vimeo.com/watch does.
const APP = `<!doctype html><meta charset="utf-8"><title>app</title><body style="margin:0">
<div id="app"><div id="shell" style="position:relative;min-height:100vh">
  <div id="top"><nav><a href="/a">Explore</a><a href="http://partner.nexus-other.example/">Partner</a>
    <img src="/menu.webp" width="20" height="20"></nav></div>
  <div id="sub" style="position:sticky;top:0"><a href="/b">Staff picks</a><button>Channels</button>
    <button>Categories</button><img src="/pick.webp" width="20" height="20"></div>
  <div id="content"></div></div></div>
<div id="ad" style="position:fixed;left:0;bottom:0;width:500px;height:70px">
  <a href="http://shop.nexus-other.example/"><img src="/ad.webp" width="500" height="70"></a></div>
<script>setTimeout(() => {
  document.getElementById('content').innerHTML = '<p>' + 'Video açıklaması. '.repeat(200) + '</p>';
}, 5000);</script>`;

test('AX-Brain never hides a page that is still loading its content', async ({
  context,
  worker,
}) => {
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).some((c) => c.id === 'brain-scan'),
      ),
    )
    .toBe(true);
  const { port, server } = await startServer(APP);
  const p = await context.newPage();
  await p.goto(`http://www.nexus-test.example:${port}/`);
  await expect(p.locator('#ad')).toBeHidden();
  await expect(p.locator('#content p')).toBeVisible({ timeout: 10_000 });
  await p.waitForTimeout(1000);
  for (const id of ['shell', 'top', 'sub']) await expect(p.locator(`#${id}`)).toBeVisible();
  server.close();
});

test('AX-Brain leaves sign-in boxes alone and still hides ad layers', async ({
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
  const { port, server } = await startServer(PAGE);
  const p = await context.newPage();
  await p.goto(`http://www.nexus-test.example:${port}/`);
  await expect(p.locator('#bet')).toBeHidden();
  // The same layer with nothing said about signing in, after a click on an ordinary button.
  await p.click('#other');
  await expect(p.locator('#trap')).toBeHidden();
  await p.waitForTimeout(3500);
  await p.click('#login');
  await expect(p.locator('#qr')).toBeAttached();
  await p.waitForTimeout(3500);
  const shown: Record<string, boolean> = {};
  for (const id of ['social', 'phone', 'qr']) shown[id] = await p.locator(`#${id}`).isVisible();
  expect(shown).toEqual({ social: true, phone: true, qr: true });
  // Only the dialog is spared, not every layer the page shows from then on.
  await expect(p.locator('#late')).toBeAttached();
  await expect(p.locator('#late')).toBeHidden();
  server.close();
});

const LINKS = '<a href="/hesabim">Hesabım</a><br><a href="/siparislerim">Siparişlerim</a><br>';
const AVATAR = '<img src="/me.gif" width="40" height="40" alt="">';
const FLOATING = 'position:absolute;width:280px;height:320px;z-index:9999';
const ON_TOP = 'position:fixed;width:300px;height:250px;z-index:99999';
/** Account menus as sites build them: attributes of the button, style and content of the menu. */
const MENUS: Record<string, [string, string, string]> = {
  avatar: ['', ON_TOP, `${AVATAR}${LINKS}<a href="/cikis">Çıkış Yap</a>`],
  progress: ['', FLOATING, `<p>Profilin %60 tamamlandı</p>${LINKS}<button>Çıkış Yap</button>`],
  promo: ['', FLOATING, `<p>Devam et, premium kazan</p>${LINKS}<button>Çıkış Yap</button>`],
  otherSite: [
    '',
    ON_TOP,
    `${AVATAR}<a href="http://help.nexus-other.example/">Help</a><button>Sign out</button>`,
  ],
  // Nothing about signing out: the button says that it opens a menu.
  declared: [
    'aria-haspopup="menu" aria-expanded="false"',
    ON_TOP,
    '<p>Profilin %60 tamamlandı</p><a href="http://blog.nexus-other.example/">Blog</a><button>Tema</button>',
  ],
};

/** `ready`: menu and ad are in the page from the start and the click only shows them. */
const menuPage = (name: string, ready: boolean) => {
  const [attrs, style, body] = MENUS[name] ?? ['', '', ''];
  const menu = (extra: string) =>
    `<div id="menu" style="${style};right:20px;top:60px;background:#fff;${extra}">${body}</div>`;
  const ad = `<div id="ad" style="position:fixed;left:0;bottom:0;width:300px;height:250px;z-index:99999">
    <a href="http://bet.nexus-other.example/?clickid=1">Kazan</a><button aria-label="close">×</button></div>`;
  return `<!doctype html><meta charset="utf-8"><title>${name}</title>
<button id="me" ${attrs} style="position:absolute;right:20px;top:10px">Hesap</button>
<main><h1>Haber</h1><p>${'Ürün açıklaması burada. '.repeat(80)}</p></main>${ready ? `${menu('display:none')}<div id="slot" hidden>${ad}</div>` : ''}
<script>document.getElementById('me').onclick = () => {
  const m = document.getElementById('menu');
  if (m) {
    m.style.display = 'block';
    document.getElementById('slot').hidden = false;
  } else document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(ad + menu(''))});
};</script>`;
};

test('AX-Brain leaves account menus open and still hides the ad that came with the click', async ({
  context,
  worker,
}) => {
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).some((c) => c.id === 'brain-scan'),
      ),
    )
    .toBe(true);
  const { port, server } = await startServer((req, res) => {
    const [name = '', ready] = (req.url ?? '').slice(1).split('?');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(menuPage(name, ready === 'ready'));
  });
  try {
    const seen: Record<string, string> = {};
    const names = Object.keys(MENUS).flatMap((n) => [n, `${n}?ready`]);
    await Promise.all(
      names.map(async (name) => {
        const p = await context.newPage();
        await p.goto(`http://www.nexus-test.example:${port}/${name}`);
        await p.waitForTimeout(1000);
        await p.click('#me');
        await p.waitForTimeout(2000);
        const state = async (id: string) =>
          (await p.locator(id).isVisible()) ? 'shown' : 'hidden';
        seen[name] = `menu ${await state('#menu')}, ad ${await state('#ad')}`;
      }),
    );
    expect(seen).toEqual(Object.fromEntries(names.map((name) => [name, 'menu shown, ad hidden'])));
  } finally {
    server.close();
  }
});
