// AX-Brain layer 2: learns third-party trackers from what they do across sites (Privacy Badger's
// idea). Pure functions; the background feeds it request signals and turns the result into rules.

import { CDN_COOKIE_HOSTS } from '../core/cdn-cookies.ts';
import { PROTECTED_HOSTS } from '../core/protected-hosts.ts';
import { looksLikeId } from './id-value.ts';
import { MAX_PICKED_LINK_SITES, MAX_PICKED_TEXT, type Pick } from './picked.ts';
import { IMMUNE_ROOTS } from './brain.ts';
import { isSafePlatform } from './scorer.ts';
import { siteKey } from '../../shared/url.ts';

export { looksLikeId };

/**
 * How a third party showed it can tell a visitor apart, or ('ad') that it served a frame, image or
 * video AX-Brain hid as an ad: ad servers the lists miss are learned the same way as trackers.
 */
export type TrackerSignal = 'cookie' | 'id-param' | 'storage' | 'fingerprint' | 'ad';
export const TRACKER_SIGNALS: readonly TrackerSignal[] = [
  'cookie',
  'id-param',
  'storage',
  'fingerprint',
  'ad',
];

export interface TrackerRecord {
  /** Registrable domain of the third party. */
  domain: string;
  /** First-party sites it tracked on, oldest first. */
  sites: string[];
  signals: TrackerSignal[];
  /** Sites where it served something AX-Brain hid as an ad; absent in records from before 5.7. */
  adSites?: string[];
  firstSeen: number;
  lastSeen: number;
}

/** watch: seen, not acted on; cookie: its cookies are dropped; block: its requests are blocked. */
export type TrackerState = 'watch' | 'cookie' | 'block';

/** What the AX-Brain panel shows per learned domain. */
export interface TrackerView {
  domain: string;
  state: TrackerState;
  sites: number;
  signals: TrackerSignal[];
  lastSeen: number;
}

export const MAX_TRACKERS = 2000;
export const TRACKER_TTL_MS = 60 * 24 * 60 * 60 * 1000;
/** Tracking on this many different sites drops the domain's cookies. */
export const COOKIE_SITES = 3;
/** It keeps going: this many sites with two kinds of signal blocks it. */
export const BLOCK_SITES = 6;
/** Ads from it hidden on this many different sites block it: one site alone cannot teach this. */
export const AD_BLOCK_SITES = 3;
/** Sites kept per record; enough to decide, small enough for 2,000 records. */
const MAX_SITES = 12;

const under = (host: string, d: string) => host === d || host.endsWith(`.${d}`);

/** Never learned: sign-in, payment, bank and big platform domains, whose loss breaks pages. */
export function neverLearn(domain: string): boolean {
  return (
    PROTECTED_HOSTS.some((h) => under(h, domain) || under(domain, h)) ||
    isSafePlatform(domain) ||
    IMMUNE_ROOTS.has(domain)
  );
}

/**
 * Hosts that serve many sites' own images, frames and players. An ad AX-Brain hid may come from
 * one, but blocking it would break every site that keeps its own files there.
 */
const SHARED_HOSTS = [
  'akamaihd.net',
  'akamaized.net',
  'b-cdn.net',
  'bunnycdn.com',
  'cloudinary.com',
  'imgix.net',
  'imgur.com',
  'wp.com',
  'wordpress.com',
  'gravatar.com',
  'vimeo.com',
  'vimeocdn.com',
  'jwplayer.com',
  'jwpcdn.com',
  'jwpltx.com',
  'dailymotion.com',
  'dmcdn.net',
  'brightcove.net',
];
export const sharedHost = (domain: string) => SHARED_HOSTS.some((h) => under(domain, h));

/**
 * Sites of a hidden ad's servers that may be learned as ad servers on `site`: not the site itself,
 * and none that also serves the page's visible images (`shown`), as sister sites' shared image
 * server does.
 */
export function adServerDomains(
  site: string,
  sources: readonly string[],
  shown: readonly string[],
): string[] {
  const visible = new Set(shown.map(siteKey));
  return [...new Set(sources.map(siteKey))].filter(
    (d): d is string => !!d && d !== site && !visible.has(d),
  );
}

/**
 * The domains a pick on `site` teaches. Nothing from a box that holds page content, nothing the
 * page itself or a well-known site (`known`) owns, and nothing whose loss breaks pages.
 */
export function pickedDomains(
  site: string,
  pick: Pick,
  known: (domain: string) => boolean,
): string[] {
  if (pick.textLength > MAX_PICKED_TEXT) return [];
  const leads = [...new Set(pick.links.map(siteKey))].filter((d): d is string => !!d && d !== site);
  if (leads.length > MAX_PICKED_LINK_SITES) return [];
  const servers = adServerDomains(site, pick.sources, pick.shown);
  return [...new Set([...leads, ...servers])].filter(
    (d) => !neverLearn(d) && !sharedHost(d) && !cookieOnly(d) && !known(d),
  );
}

/** Pages need these files; at most their cookies go (Privacy Badger's "cookieblock" list). */
export function cookieOnly(domain: string): boolean {
  return CDN_COOKIE_HOSTS.some((h) => under(h, domain));
}

export function stateOf(r: TrackerRecord): TrackerState {
  if (cookieOnly(r.domain)) return r.sites.length >= COOKIE_SITES ? 'cookie' : 'watch';
  if (r.sites.length >= BLOCK_SITES && r.signals.length >= 2) return 'block';
  if ((r.adSites?.length ?? 0) >= AD_BLOCK_SITES) return 'block';
  return r.sites.length >= COOKIE_SITES ? 'cookie' : 'watch';
}

/**
 * Notes one signal from `domain` on `site`. Returns true when the record's state changed, which is
 * when the rules need rebuilding.
 */
export function observe(
  records: Map<string, TrackerRecord>,
  domain: string,
  site: string,
  signal: TrackerSignal,
  now: number,
): boolean {
  if (!domain || !site || domain === site || neverLearn(domain)) return false;
  if (signal === 'ad' && (sharedHost(domain) || cookieOnly(domain))) return false;
  const r = records.get(domain);
  if (!r) {
    // An ad is not tracking: it counts only toward blocking an ad server, never toward cookies.
    records.set(domain, {
      domain,
      sites: signal === 'ad' ? [] : [site],
      signals: [signal],
      ...(signal === 'ad' ? { adSites: [site] } : {}),
      firstSeen: now,
      lastSeen: now,
    });
    return false;
  }
  const before = stateOf(r);
  r.lastSeen = now;
  if (signal !== 'ad' && !r.sites.includes(site)) {
    r.sites.push(site);
    if (r.sites.length > MAX_SITES) r.sites.shift();
  }
  if (!r.signals.includes(signal)) r.signals.push(signal);
  if (signal === 'ad') {
    const ads = (r.adSites ??= []);
    if (!ads.includes(site)) {
      ads.push(site);
      if (ads.length > MAX_SITES) ads.shift();
    }
  }
  return stateOf(r) !== before;
}

/**
 * The page broke on `site`, or the user said AX-Brain was wrong there: what it hid there no longer
 * counts as an ad. `touched`: records to save; `changed`: a state moved, so rules need rebuilding.
 */
export function unlearnAds(
  records: Map<string, TrackerRecord>,
  site: string,
): { touched: string[]; changed: boolean } {
  const touched: string[] = [];
  let changed = false;
  for (const r of records.values()) {
    if (!r.adSites?.includes(site)) continue;
    const before = stateOf(r);
    r.adSites = r.adSites.filter((s) => s !== site);
    if (r.adSites.length === 0) r.signals = r.signals.filter((s) => s !== 'ad');
    touched.push(r.domain);
    changed ||= stateOf(r) !== before;
  }
  return { touched, changed };
}

/** Drops records unseen for 60 days, then the least recently seen past 2,000. */
export function prune(records: Map<string, TrackerRecord>, now: number): TrackerRecord[] {
  const dropped: TrackerRecord[] = [];
  for (const r of records.values()) {
    if (now - r.lastSeen > TRACKER_TTL_MS) dropped.push(r);
  }
  const live = [...records.values()].filter((r) => now - r.lastSeen <= TRACKER_TTL_MS);
  if (live.length > MAX_TRACKERS) {
    live.sort((a, b) => a.lastSeen - b.lastSeen);
    dropped.push(...live.slice(0, live.length - MAX_TRACKERS));
  }
  for (const r of dropped) records.delete(r.domain);
  return dropped;
}

/** Domains per action, sorted so the same knowledge makes the same rules. */
export function learnedDomains(records: Iterable<TrackerRecord>): {
  cookie: string[];
  block: string[];
} {
  const cookie: string[] = [];
  const block: string[] = [];
  for (const r of records) {
    const st = stateOf(r);
    if (st === 'block') block.push(r.domain);
    else if (st === 'cookie') cookie.push(r.domain);
  }
  return { cookie: cookie.sort(), block: block.sort() };
}

export function hasIdParam(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  for (const v of u.searchParams.values()) {
    if (looksLikeId(v)) return true;
  }
  return false;
}
