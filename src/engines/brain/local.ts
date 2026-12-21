import { normalizeModel, type BrainModel } from './brain.ts';

/** Same key as the v4 JS line, so a model trained there carries over. */
export const BRAIN_KEY = 'axBrainModel';
export const PAUSED_KEY = 'axBrainPaused';
export const NANO_KEY = 'axBrainNano';

/** The names of a host's site, worked out once by the worker, which has the public suffix list. */
export const SITE_INFO_PREFIX = 'site/';
export const siteInfoKey = (hostname: string) => `${SITE_INFO_PREFIX}${hostname}`;

export interface SiteInfo {
  root: string;
  site: string;
}

export const localBrainKeys = (hostname: string) => [
  siteInfoKey(hostname),
  BRAIN_KEY,
  PAUSED_KEY,
  NANO_KEY,
];

/**
 * What `brain/model` would answer, read by a page's top frame from `storage.local`, so that a site
 * seen before does not wake the worker. Null: AX-Brain rests on this site. Undefined: ask the
 * worker, for a site not seen yet or because layer 3 runs there.
 *
 * Sites with AX-Brain switched off never get here: its script is not registered on them. A frame
 * cannot tell which site its tab is on, so frames always ask.
 */
export function localBrain(
  stored: Record<string, unknown>,
  hostname: string,
  now = Date.now(),
): { model: BrainModel; nano: boolean; root: string } | null | undefined {
  const info = stored[siteInfoKey(hostname)] as Partial<SiteInfo> | undefined;
  if (typeof info?.root !== 'string' || typeof info.site !== 'string') return undefined;
  if (stored[NANO_KEY] === true) return undefined;
  const until = (stored[PAUSED_KEY] as Record<string, unknown> | undefined)?.[info.site];
  if (typeof until === 'number' && until > now) return null;
  return { model: normalizeModel(stored[BRAIN_KEY]), nano: false, root: info.root };
}
