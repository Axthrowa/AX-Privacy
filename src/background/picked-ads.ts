import { addPicked, normalizePicked, PICKED_KEY, type Pick } from '../engines/brain/picked.ts';
import { pickedDomains } from '../engines/brain/trackers.ts';
import { TRUSTED_POPUP_SITES } from '../engines/security/heuristics.ts';
import { siteKey } from '../shared/url.ts';
import { noteAdSources } from './trackers.ts';

/** Well-known sites: their links and files are content on many other sites, never one ad. */
const KNOWN = new Set(TRUSTED_POPUP_SITES);

let queue: Promise<unknown> = Promise.resolve();

/**
 * The user picked an ad on `pageUrl`. Its servers count toward blocking them everywhere (as ads
 * AX-Brain hides do); where it leads and who served it are hidden on other sites from now on.
 */
export function learnPickedAd(pageUrl: string | undefined, pick: Pick): Promise<void> {
  const site = siteKey(pageUrl);
  if (!pageUrl || !site) return Promise.resolve();
  const run = queue.then(async () => {
    await noteAdSources(pageUrl, pick.sources, false, pick.shown);
    const domains = pickedDomains(site, pick, (d) => KNOWN.has(d));
    if (domains.length === 0) return;
    const list = normalizePicked((await chrome.storage.local.get(PICKED_KEY))[PICKED_KEY]);
    await chrome.storage.local.set({ [PICKED_KEY]: addPicked(list, domains, site, Date.now()) });
  });
  queue = run.catch(() => undefined);
  return run;
}

export async function pickedAdCount(): Promise<number> {
  return normalizePicked((await chrome.storage.local.get(PICKED_KEY))[PICKED_KEY]).length;
}

export const forgetPickedAds = (): Promise<void> => chrome.storage.local.remove(PICKED_KEY);
