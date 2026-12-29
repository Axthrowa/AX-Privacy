import { fastHash, type Features } from '../engines/adblock/generic-tokens.ts';

/**
 * Hiding results by host, in `storage.local` because content scripts can read it. A site seen before
 * is styled from here without waking the service worker, which otherwise stays alive for as long as
 * pages keep opening.
 */
export const CACHE_PREFIX = 'cosmetic/';

export const startKey = (hostname: string) => `${CACHE_PREFIX}${hostname}`;

/** The same features in any order give the same key, in the page and in the worker. */
export function domKey(hostname: string, f: Features): string {
  const all = [...f.classes, ...f.ids, ...f.hrefs].sort().join('\n');
  return `${CACHE_PREFIX}${hostname}/${fastHash(all)}`;
}

/**
 * The host a frame's hiding is stored under. It also depends on the site around the frame (hiding may
 * be off there), so frames are stored per top host; null when that is unknown, and nothing is cached.
 */
export function storedHost(
  hostname: string,
  isTop: boolean,
  topHostname: string | null,
): string | null {
  if (!hostname) return null;
  if (isTop) return hostname;
  return topHostname ? `${topHostname}>${hostname}` : null;
}

export interface CachedStyle<Rule> {
  css: string;
  extended: Rule[];
}
