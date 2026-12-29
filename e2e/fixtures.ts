import { test as base, chromium, type BrowserContext, type Worker } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const BRAVE_PATH =
  process.env.BRAVE_PATH ?? 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
/** Brave, or Playwright's Chromium standing in for Chrome (which no longer loads unpacked extensions from the command line). */
export type BrowserKind = 'brave' | 'chromium';
/** What About shows for the browser, once detected. */
export const browserLabel = (kind: BrowserKind) =>
  kind === 'brave' ? 'Tarayıcı: Brave' : 'Tarayıcı: Brave değil (Chromium tabanlı veya Firefox)';
export const EXTENSION_DIR = resolve(import.meta.dirname, '../dist/chrome');
/** Content scripts registered with default settings, sorted by id. */
export const BASE_SCRIPTS = [
  'brain-scan',
  'brain-signals',
  'consent',
  'consent-eval',
  'cosmetic',
  'fp-noise',
  'gpc',
  'link-clean',
  'miner-guard',
  'page-events',
  'page-security',
  'popup-notice',
  'popups',
  'popups-allowed',
  'scriptlets',
  'tw-ads',
  'video-generic',
  'yt-ads',
  'yt-autoskip',
  'yt-guard',
  'yt-skip',
  'yt-sponsored',
];
/** Fake hosts resolved to the local test server; nothing leaves the machine. */
export const TEST_HOSTS = [
  '*.nexus-test.example',
  '*.nexus-other.example',
  '*.nexus-third.example',
  // An ad server AX-Brain learns to block (e2e/brain.spec.ts).
  '*.nexus-adsrv.example',
  'www.googletagmanager.com',
  'www.youtube.com',
  'www.youtube-nocookie.com',
  'www.twitch.tv',
  'edge.ads.twitch.tv',
  // The Twitch filter's token and playlist hosts: unreachable here, never the real service.
  'gql.twitch.tv',
  'usher.ttvnw.net',
];

/** sponsor.ajay.app is mapped here (its port included), so SponsorBlock lookups stay local. */
export const SPONSORBLOCK_TEST_PORT = 47443;

const TEST_PAGE = `<!doctype html><title>AX test</title>
<div class="nexus-test-ad">AD</div><div class="keep">KEEP</div>`;

/**
 * Launches Brave with a throwaway profile; never touches the user's real profile. Shields are off
 * in that profile so what gets blocked is AX's doing.
 */
export async function launchBrave(
  extensions: string[],
  args: string[] = [],
  lang = 'tr',
  kind: BrowserKind = 'brave',
) {
  const profile = await mkdtemp(join(tmpdir(), 'nexus-e2e-'));
  await mkdir(join(profile, 'Default'));
  // The browser's own language, which AX's interface follows. The tests read the Turkish one.
  await writeFile(join(profile, 'Local State'), JSON.stringify({ intl: { app_locale: lang } }));
  await writeFile(
    join(profile, 'Default', 'Preferences'),
    JSON.stringify({ profile: { default_content_setting_values: { braveShields: 2 } } }),
  );
  const context = await chromium.launchPersistentContext(profile, {
    ...(kind === 'chromium' ? { channel: 'chromium' } : { executablePath: BRAVE_PATH }),
    locale: lang,
    headless: true,
    // HSTS-preloaded test hosts (youtube.com, twitch.tv) are served with a throwaway certificate.
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${extensions.join(',')}`,
      `--load-extension=${extensions.join(',')}`,
      '--no-first-run',
      '--no-default-browser-check',
      // ignoreHTTPSErrors does not reach the extension service worker (SponsorBlock lookups).
      '--ignore-certificate-errors',
      `--host-resolver-rules=${[
        ...TEST_HOSTS.map((h) => `MAP ${h} 127.0.0.1`),
        `MAP sponsor.ajay.app 127.0.0.1:${SPONSORBLOCK_TEST_PORT}`,
      ].join(', ')}`,
      ...args,
    ],
  });
  return {
    context,
    async close() {
      await context.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

export async function startServer(
  handler: string | RequestListener = TEST_PAGE,
): Promise<{ origin: string; port: number; server: Server }> {
  const server = createServer(
    typeof handler === 'string'
      ? (_req, res) => {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(handler);
        }
      : handler,
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, port, server };
}

const OPENSSL = process.env.OPENSSL ?? 'C:/Program Files/Git/usr/bin/openssl.exe';

/** HTTPS twin of `startServer`, with a self-signed certificate made for this run only. */
export async function startHttpsServer(
  handler: RequestListener,
  port = 0,
): Promise<{ port: number; server: HttpsServer }> {
  const dir = await mkdtemp(join(tmpdir(), 'nexus-cert-'));
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
  execFileSync(
    OPENSSL,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=nexus-test',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  );
  const server = createHttpsServer(
    { key: await readFile(key), cert: await readFile(cert) },
    handler,
  );
  await rm(dir, { recursive: true, force: true });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  return { port: (server.address() as AddressInfo).port, server };
}

/**
 * A copy of the built extension whose optional permissions (rule feedback) are granted
 * at install, since a test cannot answer the browser's permission prompt.
 */
export async function withOptionalGranted(source = EXTENSION_DIR): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'nexus-granted-'));
  await cp(source, dir, { recursive: true });
  const file = join(dir, 'manifest.json');
  const m = JSON.parse(await readFile(file, 'utf8')) as {
    permissions: string[];
    optional_permissions?: string[];
  };
  m.permissions.push(...(m.optional_permissions ?? []));
  delete m.optional_permissions;
  await writeFile(file, JSON.stringify(m));
  return dir;
}

export const test = base.extend<{
  browserKind: BrowserKind;
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  origin: string;
}>({
  browserKind: ['brave', { option: true }],
  context: async ({ browserKind }, use) => {
    const brave = await launchBrave([EXTENSION_DIR], [], 'tr', browserKind);
    await use(brave.context);
    await brave.close();
  },
  worker: async ({ context }, use, testInfo) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(worker);
    if (testInfo.status === testInfo.expectedStatus) return;
    // Very rarely no content script is registered 5 s after the first start; not reproduced yet.
    const state = await worker
      .evaluate(async () => ({
        scripts: (await chrome.scripting.getRegisteredContentScripts()).length,
        rules: (await chrome.declarativeNetRequest.getDynamicRules()).length,
        local: Object.keys(await chrome.storage.local.get(null)),
        session: Object.keys(await chrome.storage.session.get(null)),
      }))
      .catch(String);
    console.log('extension state after the failure:', JSON.stringify(state));
  },
  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },
  // eslint-disable-next-line no-empty-pattern
  origin: async ({}, use) => {
    const { origin, server } = await startServer();
    await use(origin);
    server.close();
  },
});

export const expect = test.expect;
