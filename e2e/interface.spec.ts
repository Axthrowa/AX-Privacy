import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { SETTINGS_INDEX } from '../src/dashboard/search.ts';

const panel = async (page: Page, id: string, hash: string) => {
  await page.goto(`chrome-extension://${id}/dashboard.html#${hash}`);
  await expect(page.getByRole('navigation', { name: 'Sayfalar' })).toBeVisible();
};

test('every setting the search knows is on the page it names', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1100, height: 800 });
  await panel(page, extensionId, 'overview');
  for (const { page: id, label } of SETTINGS_INDEX) {
    await page.evaluate((hash) => (location.hash = hash), id);
    await expect(
      page.locator('main').getByText(label, { exact: true }).first(),
      label,
    ).toBeVisible();
  }
});

test('the search leads to a setting by part of its name, from the keyboard', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1100, height: 600 });
  await panel(page, extensionId, 'overview');
  const search = page.getByRole('searchbox', { name: 'Ayar ara' });
  await search.fill('WEBRTC');
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(1);
  await search.press('Enter');
  await expect(page).toHaveURL(/#privacy$/);
  await expect(
    page.getByText('WebRTC ile yerel IP adresini gizle', { exact: true }),
  ).toBeInViewport();
  await expect(search).toHaveValue('');
  await search.fill('zzz');
  await expect(page.getByText('Sonuç yok')).toBeVisible();
});

test('the look can be changed and is kept', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light' });
  await panel(page, extensionId, 'appearance');
  const root = page.locator('html');
  await page.getByLabel('Tema', { exact: true }).selectOption('system');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('radio', { name: 'Mor' }).click();
  await expect(root).toHaveAttribute('data-accent', 'purple');
  await page.getByRole('switch', { name: 'AX-Brain kartı' }).click();

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.locator('html')).toHaveAttribute('data-accent', 'purple');
  // The colour itself, not only its name: the theme's own tokens must not win over it.
  await expect
    .poll(() =>
      popup.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
      ),
    )
    .toBe('#7c3aed');
  const modules = popup.getByText('Koruma modülleri');
  await expect(modules).toBeVisible();
  await expect(popup.getByText('AX-Brain öğrenen kalkan')).toHaveCount(0);
  await popup.getByRole('button', { name: 'Sade görünüm' }).click();
  await expect(modules).toHaveCount(0);
  await popup.reload();
  await expect(popup.getByRole('button', { name: 'Ayrıntılı görünüm' })).toBeVisible();
  await expect(modules).toHaveCount(0);
});

test('after two reloads in a row, the popup offers to find what broke it', async ({
  context,
  extensionId,
  worker,
  origin,
}) => {
  // The page itself reports a reload, so its script must be there: it is registered on install.
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).some((c) => c.id === 'page-events'),
      ),
    )
    .toBe(true);
  const site = await context.newPage();
  await site.goto(origin);
  const tabId = await worker.evaluate(
    async () => (await chrome.tabs.query({})).find((t) => t.url?.startsWith('http://127'))?.id,
  );
  const popup = await context.newPage();
  await popup.addInitScript((id) => {
    chrome.tabs.query = (async () => [await chrome.tabs.get(id ?? 0)]) as typeof chrome.tabs.query;
  }, tabId);
  const offer = popup.getByText('Bu sitede bir şey mi bozuk?');
  const open = async () => {
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByText('Bu sayfada engellenen')).toBeVisible();
  };
  await site.reload();
  await open();
  await expect(offer).toHaveCount(0);
  await site.reload();
  await open();
  await expect(offer).toBeVisible();
  await popup.screenshot({});
  await popup.getByRole('button', { name: 'Sorunu bul' }).click();
  await expect(popup.getByRole('region', { name: 'Sorun giderme' })).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test('the popup opens the way for a sign-in and says when protection returns', async ({
  context,
  extensionId,
  worker,
  origin,
}) => {
  const site = await context.newPage();
  await site.goto(origin);
  const tabId = await worker.evaluate(
    async () => (await chrome.tabs.query({})).find((t) => t.url?.startsWith('http://127'))?.id,
  );
  const popup = await context.newPage();
  // The popup asks for the active tab; opened as a page, that would be itself.
  await popup.addInitScript((id) => {
    chrome.tabs.query = (async () => [await chrome.tabs.get(id ?? 0)]) as typeof chrome.tabs.query;
  }, tabId);
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Giriş çalışmıyor' }).click();
  await expect(popup.getByText(/\d\d:\d\d'de|kendiliğinden açılır/)).toBeVisible();
  const minutes = await worker.evaluate(async () => {
    const { settings } = (await chrome.storage.local.get('settings')) as {
      settings: { pauseUntil: Record<string, number> };
    };
    return ((settings.pauseUntil['127.0.0.1'] ?? 0) - Date.now()) / 60_000;
  });
  expect(minutes).toBeGreaterThan(9);
  expect(minutes).toBeLessThanOrEqual(10);
});

test('the right-click menu is there after install', async ({ worker }) => {
  // The browser has no way to list menu items; changing one that is missing fails.
  for (const id of ['pick', 'pause', 'sign-in', 'popups']) {
    await expect
      .poll(() =>
        worker.evaluate(
          (item) =>
            chrome.contextMenus.update(item, { enabled: true }).then(
              () => true,
              () => false,
            ),
          id,
        ),
      )
      .toBe(true);
  }
  const keys = await worker.evaluate(async () =>
    (await chrome.commands.getAll()).map((c) => c.name).sort(),
  );
  expect(keys).toEqual(expect.arrayContaining(['pause', 'pick', 'sign-in']));
});
