/** From the pop-up guard (page's world) to the notice (extension's world). */
export const POPUP_BLOCKED_EVENT = 'ax-popup-blocked';

export interface BlockedPopup {
  /** Full address, or null for a window without one. */
  url: string | null;
  host: string;
  /** The user clicked a button that looks like it asked for this window. */
  show: boolean;
}

/** The page can send this event too, so nothing in it is taken as given. */
export function parseBlockedPopup(detail: unknown): BlockedPopup | null {
  if (typeof detail !== 'string' || detail.length > 4096) return null;
  let raw: { url?: unknown; show?: unknown } | null;
  try {
    raw = JSON.parse(detail) as typeof raw;
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || typeof raw.url !== 'string') return null;
  const show = raw.show === true;
  if (raw.url === '' || raw.url.startsWith('about:')) return { url: null, host: '', show };
  try {
    const u = new URL(raw.url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return { url: u.href, host: u.hostname, show };
  } catch {
    return null;
  }
}
