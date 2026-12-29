import { parse } from 'tldts';
import { CACHE_PREFIX, domKey, startKey, storedHost } from '../shared/cosmetic-cache.ts';
import { SITE_INFO_PREFIX } from '../engines/brain/local.ts';
import { markKey, MARK_PREFIX, type PageMark } from '../shared/page-mark.ts';
import type { DomFeatures } from '../shared/messages.ts';
import type { ExtendedRule, Settings } from '../shared/types.ts';
import { cosmeticEngine } from './filters.ts';
import type { SenderContext } from './router.ts';

function page(url: string) {
  const p = parse(url, { allowPrivateDomains: true });
  return { url, hostname: p.hostname ?? '', domain: p.domain ?? '' };
}

const CACHE_MAX_BYTES = 5_000_000;

/** What pages of a site seen before read from storage instead of asking the worker. */
const SITE_CACHES = [CACHE_PREFIX, MARK_PREFIX, SITE_INFO_PREFIX];

/**
 * Forgets cached page styles, whose filters changed, and what else is kept by site, whose checks
 * may have changed with a new version.
 */
export async function clearCosmeticCache(): Promise<void> {
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(
    Object.keys(all).filter((k) => SITE_CACHES.some((prefix) => k.startsWith(prefix))),
  );
}

/** The icon's mark for the origin of `url`, read by the page-events content script. */
export async function rememberMark(url: string, mark: PageMark): Promise<void> {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return;
  }
  if ((await chrome.storage.local.getBytesInUse()) > CACHE_MAX_BYTES) await clearCosmeticCache();
  await chrome.storage.local.set({ [markKey(origin)]: mark });
}

/** The host the sending frame's results are stored under, as the page reads them; null: not stored. */
export function cacheHost(ctx: Pick<SenderContext, 'url' | 'tabUrl' | 'frameId'>): string | null {
  const top = ctx.tabUrl ? page(ctx.tabUrl).hostname || null : null;
  return storedHost(page(ctx.url).hostname, ctx.frameId === 0, top);
}

/** Keys carry the hostname, so pages in private windows are never remembered. */
async function remember(
  ctx: SenderContext,
  key: (host: string) => string,
  entry: { css: string; extended: ExtendedRule[] },
) {
  const host = cacheHost(ctx);
  if (ctx.incognito || host === null) return;
  if ((await chrome.storage.local.getBytesInUse()) > CACHE_MAX_BYTES) await clearCosmeticCache();
  await chrome.storage.local.set({ [key(host)]: entry });
}

/** USER origin so page `!important` rules cannot override hiding. */
async function inject(ctx: SenderContext, css: string): Promise<void> {
  if (!css || ctx.tabId === undefined) return;
  const target: chrome.scripting.InjectionTarget = ctx.documentId
    ? { tabId: ctx.tabId, documentIds: [ctx.documentId] }
    : { tabId: ctx.tabId, frameIds: [ctx.frameId ?? 0] };
  // The frame may be gone by now.
  await chrome.scripting.insertCSS({ target, css, origin: 'USER' }).catch(() => undefined);
}

/**
 * Generic and hostname-specific hiding for a frame at document_start. Only the first visit to a host
 * gets here; after that the content script reads the stored result itself.
 */
export async function cosmeticStart(
  s: Settings,
  ctx: SenderContext,
  generic = true,
): Promise<ExtendedRule[]> {
  const engine = await cosmeticEngine(s);
  if (!engine) return [];
  const { active, styles, extended } = engine.getCosmeticsFilters({
    ...page(ctx.url),
    getBaseRules: generic,
    getInjectionRules: false,
    getExtendedRules: true,
    getRulesFromHostname: true,
    getRulesFromDOM: false,
  });
  const entry = active ? { css: styles, extended } : { css: '', extended: [] };
  await inject(ctx, entry.css);
  await remember(ctx, startKey, entry);
  return entry.extended;
}

/** Generic rules keyed by classes, ids and links the content script found in the page. */
export async function cosmeticDom(
  s: Settings,
  ctx: SenderContext,
  features: DomFeatures,
): Promise<ExtendedRule[]> {
  const engine = await cosmeticEngine(s);
  if (!engine) return [];
  const { active, styles, extended } = engine.getCosmeticsFilters({
    ...page(ctx.url),
    classes: features.classes,
    ids: features.ids,
    hrefs: features.hrefs,
    getBaseRules: false,
    getInjectionRules: false,
    getExtendedRules: true,
    getRulesFromHostname: false,
    getRulesFromDOM: true,
  });
  const entry = active ? { css: styles, extended } : { css: '', extended: [] };
  await inject(ctx, entry.css);
  await remember(ctx, (host) => domKey(host, features), entry);
  return entry.extended;
}
