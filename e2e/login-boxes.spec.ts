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
