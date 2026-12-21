import { fastHash } from '../engines/adblock/generic-tokens.ts';

/** More than this many addresses on one page are not counted; the icon has room for four signs. */
export const MAX_COUNTED = 999;
/** A page blocks in bursts; the icon is redrawn once per burst. */
const SHOW_DELAY_MS = 200;
const key = (tabId: number) => `blocked:${tabId}`;

/** The addresses blocked on one page of a tab; `page` names that page (its document). */
interface Page {
  page?: string;
  seen: Set<number>;
}

/** As stored: versions before 6.3 kept only the list. */
type Stored = { page?: string; seen: number[] } | number[];

/**
 * What the icon shows: the different addresses blocked on a tab's page. The browser's own count
 * grows with every request and also with rules that only change headers, so it climbs on pages
 * without ads. Only hashes are kept, in session storage, to outlive the worker's naps.
 *
 * No navigation event resets it, since each one would wake the worker on every page: the browser
 * clears the icon of a tab that loads another page, and the first request blocked there names the
 * new page and starts the count over.
 */
export class BlockCount {
  private tabs = new Map<number, Promise<Page>>();
  private changed = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private store: {
      get(k: string): Promise<Stored | undefined>;
      set(k: string, v: Stored): Promise<void>;
    },
    /** The count of this tab is no longer what was last shown. */
    private show: (tabId: number) => void,
  ) {}

  private page(tabId: number): Promise<Page> {
    let p = this.tabs.get(tabId);
    if (!p) {
      p = this.store
        .get(key(tabId))
        .then((v) =>
          Array.isArray(v) ? { seen: new Set(v) } : { page: v?.page, seen: new Set(v?.seen) },
        );
      this.tabs.set(tabId, p);
    }
    return p;
  }

  private touch(tabId: number): void {
    this.changed.add(tabId);
    this.timer ??= setTimeout(() => void this.flush(), SHOW_DELAY_MS);
  }

  private async flush(): Promise<void> {
    this.timer = null;
    const ids = [...this.changed];
    this.changed.clear();
    for (const id of ids) {
      const p = await this.tabs.get(id);
      if (!p) continue;
      await this.store.set(key(id), { page: p.page, seen: [...p.seen] });
      this.show(id);
    }
  }

  /** `page`: the tab's page the request came from, when the browser says. */
  async blocked(tabId: number, url: string, page?: string): Promise<void> {
    const p = await this.page(tabId);
    if (page !== undefined && page !== p.page) {
      // Changed in place: requests blocked at the same moment wait for this same object.
      p.page = page;
      p.seen = new Set();
    }
    const { seen } = p;
    const address = fastHash(url.split(/[?#]/)[0] ?? url);
    if (seen.has(address) || seen.size >= MAX_COUNTED) return;
    seen.add(address);
    this.touch(tabId);
  }

  /** `page`: the tab's current page; a count made on another page is none of its own. */
  async count(tabId: number, page?: string): Promise<number> {
    const p = await this.page(tabId);
    return page !== undefined && p.page !== undefined && p.page !== page ? 0 : p.seen.size;
  }

  /** The page changed its address by script (as YouTube does): a new page for the user. */
  async reset(tabId: number): Promise<void> {
    (await this.page(tabId)).seen = new Set();
    this.touch(tabId);
  }
}

let pruned = 0;
/**
 * Drops the stored counts of closed tabs, at most once a minute; called when a tab starts counting,
 * so that no tab-closing event has to wake the worker.
 */
export async function forgetClosedTabs(now = Date.now()): Promise<void> {
  if (now - pruned < 60_000) return;
  pruned = now;
  const open = new Set((await chrome.tabs.query({})).map((t) => t.id));
  const stored = Object.keys(await chrome.storage.session.get(null));
  const gone = stored.filter((k) => /^blocked:\d+$/.test(k) && !open.has(Number(k.slice(8))));
  if (gone.length > 0) await chrome.storage.session.remove(gone);
}

/**
 * What a page shows or runs. Background measurements (fetch, beacons, sockets) are left out: pages
 * send them all the time, and each one would wake the worker.
 */
const COUNTED: `${chrome.webRequest.ResourceType}`[] = [
  'script',
  'sub_frame',
  'image',
  'media',
  'stylesheet',
  'object',
  'font',
];

/**
 * The page a tab shows now: its top document in Chromium, its address in Firefox, which names no
 * documents.
 */
export async function pageOf(tabId: number): Promise<string | undefined> {
  const top = await chrome.webNavigation.getFrame({ tabId, frameId: 0 }).catch(() => null);
  return (top as { documentId?: string } | null)?.documentId ?? top?.url?.split('#')[0];
}

type BlockedDetails = chrome.webRequest.OnErrorOccurredDetails & {
  documentId?: string;
  parentDocumentId?: string;
  documentLifecycle?: string;
};

/** Called at the top of the worker, so a blocked request can wake it. */
export function watchBlocked(counts: BlockCount): void {
  chrome.webRequest.onErrorOccurred.addListener(
    (raw) => {
      const d = raw as BlockedDetails;
      if (d.tabId < 0 || d.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
      // A page being left or prerendered is not the one on show.
      if (d.documentLifecycle !== undefined && d.documentLifecycle !== 'active') return;
      const top =
        d.frameId === 0 ? d.documentId : d.parentFrameId === 0 ? d.parentDocumentId : undefined;
      void (async () => counts.blocked(d.tabId, d.url, top ?? (await pageOf(d.tabId))))();
    },
    { urls: ['http://*/*', 'https://*/*'], types: COUNTED as chrome.webRequest.ResourceType[] },
  );
}
