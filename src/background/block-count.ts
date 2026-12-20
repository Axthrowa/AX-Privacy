import { fastHash } from '../engines/adblock/generic-tokens.ts';

/** More than this many addresses on one page are not counted; the icon has room for four signs. */
export const MAX_COUNTED = 999;
/** A page blocks in bursts; the icon is redrawn once per burst. */
const SHOW_DELAY_MS = 200;
const key = (tabId: number) => `blocked:${tabId}`;

/**
 * What the icon shows: the different addresses blocked on a tab's page. The browser's own count
 * grows with every request and also with rules that only change headers, so it climbs on pages
 * without ads. Only hashes are kept, in session storage, to outlive the worker's naps.
 */
export class BlockCount {
  private tabs = new Map<number, Promise<Set<number>>>();
  private changed = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private store: {
      get(k: string): Promise<number[] | undefined>;
      set(k: string, v: number[]): Promise<void>;
      remove(k: string): Promise<void>;
    },
    /** The count of this tab is no longer what was last shown. */
    private show: (tabId: number) => void,
  ) {}

  private page(tabId: number): Promise<Set<number>> {
    let p = this.tabs.get(tabId);
    if (!p) {
      p = this.store.get(key(tabId)).then((seen) => new Set(seen));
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
      const seen = await this.tabs.get(id);
      if (!seen) continue;
      await this.store.set(key(id), [...seen]);
      this.show(id);
    }
  }

  async blocked(tabId: number, url: string): Promise<void> {
    const seen = await this.page(tabId);
    const address = fastHash(url.split(/[?#]/)[0] ?? url);
    if (seen.has(address) || seen.size >= MAX_COUNTED) return;
    seen.add(address);
    this.touch(tabId);
  }

  async count(tabId: number): Promise<number> {
    return (await this.page(tabId)).size;
  }

  /** The tab shows another page. */
  reset(tabId: number): void {
    this.tabs.set(tabId, Promise.resolve(new Set()));
    this.touch(tabId);
  }

  async closed(tabId: number): Promise<void> {
    this.tabs.delete(tabId);
    this.changed.delete(tabId);
    await this.store.remove(key(tabId));
  }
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

/** Called at the top of the worker, so a blocked request can wake it. */
export function watchBlocked(counts: BlockCount): void {
  chrome.webRequest.onErrorOccurred.addListener(
    (d) => {
      if (d.tabId < 0 || d.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
      void counts.blocked(d.tabId, d.url);
    },
    { urls: ['http://*/*', 'https://*/*'], types: COUNTED as chrome.webRequest.ResourceType[] },
  );
}
