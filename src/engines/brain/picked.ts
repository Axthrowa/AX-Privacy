// AX-Brain learns from the ads the user picks: where they lead and who serves them. The same ads
// are then hidden on other sites. Page scripts load this file, so it imports nothing; what a pick
// teaches is decided in trackers.ts, the worker stores the list and brain-scan reads it.

export const PICKED_KEY = 'axPickedAds';
export const MAX_PICKED = 300;
/** A picked box with more text than this, or links to more sites, is page content, not one ad. */
export const MAX_PICKED_TEXT = 300;
export const MAX_PICKED_LINK_SITES = 3;
/** A link with more text than this is a text link, which may be anything; banners are media. */
export const MAX_LINK_TEXT = 40;

export interface PickedAd {
  /** Registrable domain the ad led to or was served from. */
  domain: string;
  /** The site it was picked on. */
  site: string;
  at: number;
}

/** What the picker read from the picked element. */
export interface Pick {
  /** Addresses of banner links in or around it. */
  links: readonly string[];
  /** Other sites' addresses of its frames, images and videos. */
  sources: readonly string[];
  /** Other sites' servers of the images and frames still on show. */
  shown: readonly string[];
  textLength: number;
}

/** `list` with `domains` added or refreshed, newest last, at most MAX_PICKED. */
export function addPicked(
  list: readonly PickedAd[],
  domains: readonly string[],
  site: string,
  now: number,
): PickedAd[] {
  const kept = list.filter((p) => !domains.includes(p.domain));
  return [...kept, ...domains.map((domain) => ({ domain, site, at: now }))].slice(-MAX_PICKED);
}

export function normalizePicked(raw: unknown): PickedAd[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is PickedAd =>
      typeof p === 'object' &&
      p !== null &&
      typeof (p as PickedAd).domain === 'string' &&
      typeof (p as PickedAd).site === 'string' &&
      typeof (p as PickedAd).at === 'number',
  );
}

/** The learned domain `host` belongs to, or null. */
export function pickedDomainOf(host: string, learned: ReadonlySet<string>): string | null {
  const labels = host.toLowerCase().split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const d = labels.slice(i).join('.');
    if (learned.has(d)) return d;
  }
  return null;
}

const MEDIA = 'img, picture, video, iframe, canvas, svg, embed, object';

/** A link whose content is a picture, video or frame and hardly any text: a banner. */
export function isBannerLink(a: HTMLAnchorElement): boolean {
  if ((a.innerText ?? a.textContent ?? '').trim().length > MAX_LINK_TEXT) return false;
  if (a.querySelector(MEDIA)) return true;
  return [a, ...a.querySelectorAll('*')]
    .slice(0, 20)
    .some((el) => getComputedStyle(el).backgroundImage.startsWith('url('));
}

/** The banner links a pick covers: inside it, or the link it sits in. */
export function bannerLinksOf(el: Element): HTMLAnchorElement[] {
  const around = el.closest('a[href]');
  const links = [
    ...(around instanceof HTMLAnchorElement ? [around] : []),
    ...el.querySelectorAll<HTMLAnchorElement>('a[href]'),
  ];
  return links.filter((a) => /^https?:/.test(a.href) && isBannerLink(a)).slice(0, 5);
}
