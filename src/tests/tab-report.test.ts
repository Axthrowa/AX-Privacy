import { describe, expect, it, vi } from 'vitest';
import { TabReports } from '../background/tab-report.ts';

function memoryStore() {
  const data = new Map<string, unknown>();
  return {
    data,
    get: vi.fn(async (k: string) => structuredClone(data.get(k)) as never),
    set: vi.fn(async (k: string, v: unknown) => void data.set(k, structuredClone(v))),
    remove: vi.fn(async (k: string) => void data.delete(k)),
  };
}

describe('TabReports', () => {
  it('lists the windows blocked on the current page, each host once', async () => {
    const r = new TabReports(memoryStore());
    const url = 'https://shop.example/a';
    await r.popupBlocked(3, url, 'id.example');
    await r.popupBlocked(3, url, 'id.example');
    await r.popupBlocked(3, url, '');
    expect((await r.report(3, url)).popups).toEqual(['id.example', '']);
    expect((await r.report(3, 'https://shop.example/b')).popups).toEqual([]);
    await r.popupBlocked(3, 'https://shop.example/b', 'pay.example');
    expect((await r.report(3, 'https://shop.example/b')).popups).toEqual(['pay.example']);
  });

  it('counts loaded and blocked requests per host and splits first from third party', async () => {
    const onBlocked = vi.fn();
    const r = new TabReports(memoryStore(), onBlocked);
    r.navigated(1, 'https://www.news.example/article');
    await r.request(1, 'https://cdn.news.example/app.js');
    await r.request(1, 'https://tracker.test/p.gif', 'net::ERR_BLOCKED_BY_CLIENT');
    await r.request(1, 'https://tracker.test/q.gif', 'net::ERR_BLOCKED_BY_CLIENT');
    await r.request(1, 'https://fonts.test/a.woff2');
    await r.request(1, 'https://flaky.test/x', 'net::ERR_CONNECTION_RESET');
    expect(await r.report(1)).toEqual({
      site: 'news.example',
      url: 'https://www.news.example/article',
      consent: null,
      insecurePassword: false,
      passwordTarget: null,
      supportScam: false,
      miner: null,
      loginBrand: null,
      brain: null,
      popups: [],
      reloaded: false,
      hosts: [
        { host: 'tracker.test', thirdParty: true, loaded: 0, blocked: 2 },
        { host: 'fonts.test', thirdParty: true, loaded: 1, blocked: 0 },
        // Seen but neither loaded nor blocked: a network error is not a block.
        { host: 'flaky.test', thirdParty: true, loaded: 0, blocked: 0 },
        { host: 'cdn.news.example', thirdParty: false, loaded: 1, blocked: 0 },
      ],
    });
    expect(onBlocked).toHaveBeenCalledTimes(2);
    expect(onBlocked).toHaveBeenCalledWith('tracker.test');
  });

  it('starts over on navigation and survives a service worker restart', async () => {
    const store = memoryStore();
    const a = new TabReports(store);
    a.navigated(2, 'https://a.example/');
    await a.request(2, 'https://t.test/x');
    await a.consent(2, { cmp: 'Onetrust', result: true });
    await a.insecurePassword(2);
    await a.flush();

    const b = new TabReports(store);
    expect((await b.report(2)).hosts).toHaveLength(1);
    expect((await b.report(2)).consent).toEqual({ cmp: 'Onetrust', result: true });
    expect((await b.report(2)).insecurePassword).toBe(true);

    b.navigated(2, 'https://b.example/');
    expect(await b.report(2)).toEqual({
      site: 'b.example',
      url: 'https://b.example/',
      hosts: [],
      consent: null,
      insecurePassword: false,
      passwordTarget: null,
      supportScam: false,
      miner: null,
      loginBrand: null,
      brain: null,
      popups: [],
      reloaded: false,
    });
    await b.closed(2);
    expect(store.data.size).toBe(0);
  });

  it('keeps a successful opt-out when another frame fails', async () => {
    const r = new TabReports(memoryStore());
    r.navigated(3, 'https://a.example/');
    await r.consent(3, { cmp: 'X', result: true });
    await r.consent(3, { cmp: 'Y', result: false });
    expect((await r.report(3)).consent).toEqual({ cmp: 'X', result: true });
  });
  it('notices a page reloaded twice in a row, as people do when it does not work', async () => {
    const r = new TabReports(memoryStore());
    const url = 'https://shop.example/login';
    const said = async (at: string, now: number) => (await r.report(5, at, now)).reloaded;
    await r.reloaded(5, url, 1_000);
    expect(await said(url, 2_000)).toBe(false);
    // Detailed reports start the page's record over at each load; the reloads must survive that.
    r.navigated(5, url);
    await r.reloaded(5, url, 20_000);
    expect(await said(url, 21_000)).toBe(true);
    expect(await said('https://shop.example/', 21_000)).toBe(false);
    expect(await said(url, 20_000 + 3 * 60_000)).toBe(false);
    // Two reloads far apart are ordinary use.
    await r.reloaded(6, url, 0);
    await r.reloaded(6, url, 90_000);
    expect((await r.report(6, url, 91_000)).reloaded).toBe(false);
  });
  it('counts AX-Brain hides per page, keeps a few vectors and hands them over once', async () => {
    const r = new TabReports(memoryStore());
    const url = 'https://news.example/a';
    const f = new Array<number>(12).fill(0);
    for (let i = 0; i < 25; i++) await r.brainHidden(4, url, ['iab-dimension', 'ad-identifier'], f);
    await r.brainHidden(4, url, ['iab-dimension'], null);
    expect((await r.report(4, url)).brain).toEqual({
      count: 26,
      reasons: { 'iab-dimension': 26, 'ad-identifier': 25 },
    });
    expect(await r.takeBrainFeatures(4)).toHaveLength(20);
    expect(await r.takeBrainFeatures(4)).toEqual([]);
    // Another page in the tab: the old counts no longer describe it.
    expect((await r.report(4, 'https://news.example/b')).brain).toBeNull();
    await r.brainHidden(4, 'https://news.example/b', ['ad-identifier'], null);
    expect((await r.report(4, 'https://news.example/b')).brain?.count).toBe(1);
  });
});
