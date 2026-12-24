import { chromium, type Page, type Worker } from '@playwright/test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE_SCRIPTS, BRAVE_PATH, EXTENSION_DIR, browserLabel, expect, test } from './fixtures.ts';
import type { BrowserKind } from './fixtures.ts';

// Third-party cookies, stripped by default since 6.5; the CDN cookie rule is then not needed.
const RULE_THIRD_PARTY_COOKIES = 3;
// Rotating ad loaders and their fallback host, blocked whenever protection is on.
const RULE_ROTATING_ADS = [11, 12];
// The five standard campaign tags, removed from page addresses while link cleaning is on.
const RULE_CAMPAIGN_PARAMS = 13;
// Player ad (VAST) requests, answered empty while the player layer is on (default).
const RULE_EMPTY_VAST = 14;
// High-entropy Client Hints, stripped from third-party requests by default.
const RULE_CLIENT_HINTS = 15;
// Ad hosts the lists miss.
const RULE_AD_HOSTS = 23;
// Brave sends the GPC header itself, so the rule for it is installed only elsewhere.
const RULE_GPC = 7;
const defaultRules = (kind: BrowserKind) => [
  RULE_THIRD_PARTY_COOKIES,
  ...(kind === 'brave' ? [] : [RULE_GPC]),
  ...RULE_ROTATING_ADS,
  RULE_CAMPAIGN_PARAMS,
  RULE_EMPTY_VAST,
  RULE_CLIENT_HINTS,
  RULE_AD_HOSTS,
];

const send = (page: Page, msg: object) => page.evaluate((m) => chrome.runtime.sendMessage(m), msg);

function browserState(worker: Worker) {
  return worker.evaluate(async () => ({
    rules: await chrome.declarativeNetRequest.getDynamicRules(),
    scripts: await chrome.scripting.getRegisteredContentScripts(),
  }));
}

test('service worker starts and registers the content script', async ({ worker, browserKind }) => {
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  expect(manifest.name).toBe('AX Privacy');
  await expect
    .poll(async () => (await browserState(worker)).scripts.map((s) => s.id).sort())
    .toEqual(BASE_SCRIPTS);
  await expect
    .poll(async () => (await browserState(worker)).rules.map((r) => r.id).sort((a, b) => a - b))
    .toEqual(defaultRules(browserKind));
});

test('custom hiding rule from the dashboard hides the element, pausing restores it', async ({
  context,
  extensionId,
  worker,
  origin,
  browserKind,
}) => {
  const dash = await context.newPage();
  await dash.goto(`chrome-extension://${extensionId}/dashboard.html#advanced`);
  await dash.getByLabel('Özel kurallar').fill('127.0.0.1##.nexus-test-ad\nbozuk satır');
  await dash.getByRole('button', { name: 'Kaydet' }).click();
  await expect(dash.getByText('0 ağ kuralı, 1 gizleme kuralı etkin')).toBeVisible();
  // The editor lists it as you type and the save lists it again.
  await expect(dash.locator('.rejected', { hasText: 'bozuk satır' }).last()).toBeVisible();

  const page = await context.newPage();
  await page.goto(origin);
  await expect(page.locator('.nexus-test-ad')).toBeHidden();
  await expect(page.locator('.keep')).toBeVisible();

  await send(dash, { type: 'site/setPaused', site: '127.0.0.1', paused: true });
  const { rules, scripts } = await browserState(worker);
  expect(rules.filter((r) => !defaultRules(browserKind).includes(r.id))).toEqual([
    expect.objectContaining({
      id: 2,
      action: { type: 'allowAllRequests' },
      condition: expect.objectContaining({ requestDomains: ['127.0.0.1'] }),
    }),
    expect.objectContaining({
      id: 5,
      action: { type: 'allow' },
      condition: expect.objectContaining({ initiatorDomains: ['127.0.0.1'] }),
    }),
  ]);
  expect(scripts[0]?.excludeMatches).toContain('*://127.0.0.1/*');
  await dash.goto(`chrome-extension://${extensionId}/dashboard.html#sites`);
  await expect(dash.getByRole('button', { name: 'Korumayı aç' })).toBeVisible();

  await page.reload();
  await expect(page.locator('.nexus-test-ad')).toBeVisible();
  const tabId = await worker.evaluate(
    async (url) => (await chrome.tabs.query({ url: `${url}/*` }))[0]?.id,
    origin,
  );
  await expect
    .poll(() => worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId))
    .toBe('OFF');

  await dash.getByRole('button', { name: 'Korumayı aç' }).click();
  await expect(dash.getByText('Duraklatılan site yok.')).toBeVisible();
  await expect
    .poll(async () => {
      const { scripts } = await browserState(worker);
      return scripts.every((s) => !s.excludeMatches?.includes('*://127.0.0.1/*'));
    })
    .toBe(true);
  await page.reload();
  await expect(page.locator('.nexus-test-ad')).toBeHidden();
});

test('a new install does not watch responses; learning trackers is opt-in', async ({
  extensionId,
  context,
  worker,
}) => {
  const listens = () => worker.evaluate(() => chrome.webRequest.onHeadersReceived.hasListeners());
  const dash = await context.newPage();
  await dash.goto(`chrome-extension://${extensionId}/dashboard.html#brain`);
  const learn = dash.getByRole('switch', { name: 'İzleyicileri ağ davranışından öğren' });
  await expect(learn).not.toBeChecked();
  expect(await listens()).toBe(false);
  await learn.click();
  await expect.poll(listens).toBe(true);
  await learn.click();
  await expect.poll(listens).toBe(false);
});

test('global switch in the popup turns everything off and back on', async ({
  context,
  extensionId,
  worker,
  browserKind,
}) => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText('Tarayıcı Sistem Sayfası')).toBeVisible();
  const global = popup.getByRole('switch', { name: 'Reklam & İzleyici Engelleme' });
  await expect(global).toBeChecked();

  await global.click();
  await expect
    .poll(async () => (await browserState(worker)).rules.map((r) => r.id))
    .toEqual([1, 9]);
  expect((await browserState(worker)).scripts).toEqual([]);
  await expect(global).not.toBeChecked();

  await global.click();
  await expect
    .poll(async () => (await browserState(worker)).rules.map((r) => r.id).sort((a, b) => a - b))
    .toEqual(defaultRules(browserKind));
  await expect
    .poll(async () => (await browserState(worker)).scripts.map((s) => s.id).sort())
    .toEqual(BASE_SCRIPTS);
});

test('records Brave detection from an extension page', async ({
  context,
  extensionId,
  browserKind,
}) => {
  const dash = await context.newPage();
  await dash.goto(`chrome-extension://${extensionId}/dashboard.html#about`);
  await expect(dash.getByText(browserLabel(browserKind), { exact: true })).toBeVisible();
});

test('web pages cannot message the extension', async ({ context, origin }) => {
  const page = await context.newPage();
  await page.goto(origin);
  const exposed = await page.evaluate(
    () =>
      typeof (globalThis as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome?.runtime
        ?.sendMessage,
  );
  expect(exposed).toBe('undefined');
});

test('files replaced between browser runs still get the new rules and keep the settings', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'nexus-update-'));
  await mkdir(join(profile, 'Default'));
  const launch = () =>
    chromium.launchPersistentContext(profile, {
      executablePath: BRAVE_PATH,
      headless: true,
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
    });
  let context = await launch();
  let worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await expect
    .poll(() =>
      worker.evaluate(
        async () => (await chrome.storage.local.get('appliedVersion')).appliedVersion,
      ),
    )
    .toBeTruthy();
  // What an older version left behind.
  await worker.evaluate(async () => {
    await chrome.scripting.unregisterContentScripts();
    await chrome.storage.local.set({
      appliedVersion: '0.10.3',
      settings: {
        version: 2,
        enabled: true,
        customRules: 'keep.example##.mine',
        enabledLists: ['easylist'],
        privacy: {},
      },
    });
    // Learned from the network: this user had granted the permission learning once needed.
    const name = (await indexedDB.databases())[0]?.name ?? '';
    await new Promise<void>((done, fail) => {
      const open = indexedDB.open(name);
      open.onerror = () => fail(new Error('no database'));
      open.onsuccess = () => {
        const tx = open.result.transaction('trackers', 'readwrite');
        tx.objectStore('trackers').put({
          domain: 'tracker.example',
          sites: ['a.example'],
          signals: ['cookie'],
          firstSeen: Date.now(),
          lastSeen: Date.now(),
        });
        tx.oncomplete = () => done();
      };
    });
  });
  await context.close();

  context = await launch();
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await expect
    .poll(() =>
      worker.evaluate(async () =>
        (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id),
      ),
    )
    .toContain('scriptlets');
  const state = await worker.evaluate(async () => {
    const { settings } = (await chrome.storage.local.get('settings')) as {
      settings: {
        customRules: string;
        version: number;
        privacy: { learnTrackers: boolean };
      };
    };
    return {
      custom: settings.customRules,
      version: settings.version,
      learns: settings.privacy.learnTrackers,
      listens: chrome.webRequest.onHeadersReceived.hasListeners(),
      rulesets: await chrome.declarativeNetRequest.getEnabledRulesets(),
    };
  });
  expect(state.custom).toBe('keep.example##.mine');
  expect(state.version).toBe(7);
  expect([state.learns, state.listens]).toEqual([true, true]);
  expect(state.rulesets).toContain('ublock-unbreak');
  await context.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('page scripts come back when the same version is loaded again', async () => {
  // Reloading an extension makes the browser forget its page scripts; the settings stay.
  const profile = await mkdtemp(join(tmpdir(), 'nexus-reload-'));
  const launch = async () => {
    const context = await chromium.launchPersistentContext(profile, {
      executablePath: BRAVE_PATH,
      headless: true,
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
    });
    return {
      context,
      worker: context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')),
    };
  };
  const scripts = (worker: Worker) =>
    worker.evaluate(async () =>
      (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id).sort(),
    );
  const first = await launch();
  await expect
    .poll(() =>
      first.worker.evaluate(
        async () => (await chrome.storage.local.get('appliedVersion')).appliedVersion,
      ),
    )
    .toBeTruthy();
  const before = await scripts(first.worker);
  expect(before).toContain('tw-ads');
  await first.context.close();

  const second = await launch();
  await expect.poll(() => scripts(second.worker)).toEqual(before);
  await second.context.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
