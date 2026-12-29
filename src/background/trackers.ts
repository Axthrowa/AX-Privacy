import {
  adServerDomains,
  hasIdParam,
  learnedDomains,
  observe,
  prune,
  stateOf,
  unlearnAds,
  type TrackerRecord,
  type TrackerSignal,
  type TrackerView,
} from '../engines/brain/trackers.ts';
import { siteKey } from '../shared/url.ts';
import { allTrackers, clearTrackers, saveTrackers } from '../storage/db.ts';
import { db } from './filters.ts';

let records: Promise<Map<string, TrackerRecord>> | null = null;
const load = () =>
  (records ??= db()
    .then(async (d) => {
      const m = new Map((await allTrackers(d)).map((r) => [r.domain, r]));
      const dropped = prune(m, Date.now());
      if (dropped.length) {
        await saveTrackers(
          d,
          [],
          dropped.map((r) => r.domain),
        );
      }
      return m;
    })
    .catch((e: unknown) => {
      // A failed open is tried again by the next caller, not kept for the worker's life.
      records = null;
      throw e;
    }));

const dirty = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
/** Writes are batched: a page makes dozens of third-party requests at once. */
const FLUSH_MS = 5000;

async function flush(): Promise<void> {
  flushTimer = undefined;
  const m = await load();
  const dropped = prune(m, Date.now()).map((r) => r.domain);
  const domains = [...dirty];
  dirty.clear();
  try {
    await saveTrackers(
      await db(),
      domains.flatMap((d) => m.get(d) ?? []),
      dropped,
    );
  } catch {
    // Still in memory: written with the next batch instead of lost when the worker sleeps.
    for (const d of domains) if (m.has(d)) dirty.add(d);
    flushLater();
  }
}
const flushLater = () =>
  (flushTimer ??= setTimeout(() => void flush().catch(() => undefined), FLUSH_MS));

export async function learnedTrackers(): Promise<{ cookie: string[]; block: string[] }> {
  return learnedDomains((await load()).values());
}

/** Newest first; the panel shows what AX-Brain acts on before what it only watches. */
export async function trackerView(limit = 200): Promise<TrackerView[]> {
  const rank = { block: 0, cookie: 1, watch: 2 } as const;
  return [...(await load()).values()]
    .map((r) => ({
      domain: r.domain,
      state: stateOf(r),
      sites: new Set([...r.sites, ...(r.adSites ?? [])]).size,
      signals: r.signals,
      lastSeen: r.lastSeen,
    }))
    .sort((a, b) => rank[a.state] - rank[b.state] || b.lastSeen - a.lastSeen)
    .slice(0, limit);
}

export async function forgetTracker(domain: string): Promise<void> {
  (await load()).delete(domain);
  dirty.delete(domain);
  await saveTrackers(await db(), [], [domain]);
}

export async function forgetAllTrackers(): Promise<void> {
  (await load()).clear();
  dirty.clear();
  await clearTrackers(await db());
}

/** Whether learning runs, and on which sites it may not; set by the settings pass. */
export interface LearnGate {
  on: boolean;
  /** Whether AX-Brain and the network layer are on for the page's site. */
  allows(site: string): boolean;
}

const incognitoTabs = new Map<number, boolean>();
async function isIncognito(d: chrome.webRequest.OnHeadersReceivedDetails): Promise<boolean> {
  // Firefox says so on the event; Chromium only on the tab.
  const flag = (d as { incognito?: boolean }).incognito;
  if (flag !== undefined) return flag;
  if (d.tabId < 0) return false;
  let known = incognitoTabs.get(d.tabId);
  if (known === undefined) {
    known = await chrome.tabs.get(d.tabId).then(
      (t) => t.incognito,
      () => false,
    );
    // Tab ids are not reused, so closed tabs only take room; a closing listener would wake the worker.
    if (incognitoTabs.size >= 1000) incognitoTabs.clear();
    incognitoTabs.set(d.tabId, known);
  }
  return known;
}

let hooks: { gate: () => Promise<LearnGate>; changed: () => void } | null = null;

/** `known`: count only for a domain already on record (the page-side notes can be faked). */
async function record(
  domain: string,
  site: string,
  signals: TrackerSignal[],
  known: boolean,
): Promise<void> {
  if (!hooks) return;
  const g = await hooks.gate();
  if (!g.on || !g.allows(site)) return;
  const m = await load();
  if (known && !m.has(domain)) return;
  const now = Date.now();
  let moved = false;
  for (const sig of signals) moved = observe(m, domain, site, sig, now) || moved;
  if (m.has(domain)) dirty.add(domain);
  flushLater();
  if (moved) hooks.changed();
}

/** A script that fingerprinted or stored an ID on the page (see content/brain-signals.ts). */
export async function notePageSignal(
  pageUrl: string,
  source: string,
  signal: 'storage' | 'fingerprint',
  incognito: boolean,
): Promise<void> {
  const site = siteKey(pageUrl);
  const domain = siteKey(source);
  if (incognito || !site || !domain || site === domain) return;
  await record(domain, site, [signal], true);
}

/** Most frame, image and video addresses read from one hidden ad. */
export const MAX_AD_SOURCES = 8;

/**
 * AX-Brain hid an ad on the page: the third parties that served its frames, images and videos.
 * Unlike page notes, these count for an unknown domain too, but only ads hidden on several sites
 * block one (AD_BLOCK_SITES), and the page cannot name another site than its own. `shown`: servers
 * of the page's visible images and frames; one of those also serves the site's own pictures (sister
 * sites share an image server), so it is no ad server, whatever sat in the hidden box.
 */
export async function noteAdSources(
  pageUrl: string,
  sources: readonly string[],
  incognito: boolean,
  shown: readonly string[] = [],
): Promise<void> {
  const site = siteKey(pageUrl);
  if (incognito || !site) return;
  for (const domain of adServerDomains(site, sources.slice(0, MAX_AD_SOURCES), shown)) {
    await record(domain, site, ['ad'], false);
  }
}

/** AX-Brain broke `site` or was told it was wrong there: its ads there are unlearned. */
export async function forgetAdSite(site: string): Promise<void> {
  const m = await load();
  const { touched, changed } = unlearnAds(m, site);
  if (!touched.length) return;
  for (const d of touched) dirty.add(d);
  flushLater();
  if (changed) hooks?.changed();
}

/** `changed` runs when a domain moves to cookie or block, so the rules can be rebuilt. */
export function installTrackerLearning(gate: () => Promise<LearnGate>, changed: () => void): void {
  hooks = { gate, changed };
}

/**
 * A third-party response with a Set-Cookie or a visitor ID in its address counts as tracking on the
 * page's site. Private windows teach nothing.
 */
function onHeaders(d: chrome.webRequest.OnHeadersReceivedDetails): undefined {
  if (d.type === 'main_frame') return;
  // Firefox names the page as documentUrl instead of initiator.
  const site = siteKey(d.initiator ?? (d as { documentUrl?: string }).documentUrl);
  const domain = siteKey(d.url);
  if (!site || !domain || site === domain) return;
  const signals: TrackerSignal[] = [];
  if (d.responseHeaders?.some((h) => h.name.toLowerCase() === 'set-cookie')) {
    signals.push('cookie');
  }
  if (hasIdParam(d.url)) signals.push('id-param');
  if (!signals.length) return;
  void (async () => {
    if (await isIncognito(d)) return;
    await record(domain, site, signals, false);
  })().catch(() => undefined);
}

/**
 * Wakes the worker for every response of every page, so it runs only on request. Without it nothing
 * is learned from the network (page notes need a record from the network first).
 */
export function setNetworkLearning(on: boolean): void {
  const event = chrome.webRequest.onHeadersReceived;
  if (!on) return event.removeListener(onHeaders);
  if (event.hasListener(onHeaders)) return;
  event.addListener(
    onHeaders,
    { urls: ['http://*/*', 'https://*/*'] },
    // Chromium hides Set-Cookie without extraHeaders; Firefox has no such option and refuses it.
    (chrome.webRequest as { OnHeadersReceivedOptions?: { EXTRA_HEADERS?: string } })
      .OnHeadersReceivedOptions?.EXTRA_HEADERS
      ? ['responseHeaders', 'extraHeaders']
      : ['responseHeaders'],
  );
}

/** Whether anything was ever learned from the network, not only from ads AX-Brain hid. */
export async function learnedFromNetwork(): Promise<boolean> {
  return [...(await load()).values()].some((r) => r.signals.some((sig) => sig !== 'ad'));
}
