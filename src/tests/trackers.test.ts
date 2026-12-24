import { describe, expect, it } from 'vitest';
import {
  adServerDomains,
  hasIdParam,
  learnedDomains,
  looksLikeId,
  MAX_TRACKERS,
  observe,
  pickedDomains,
  prune,
  stateOf,
  TRACKER_TTL_MS,
  unlearnAds,
  type TrackerRecord,
} from '../engines/brain/trackers.ts';

const sites = (n: number) => Array.from({ length: n }, (_, i) => `site${i}.com`);
const state = (m: Map<string, TrackerRecord>, d: string) => {
  const r = m.get(d);
  if (!r) throw new Error(`${d} not recorded`);
  return stateOf(r);
};

describe('AX-Brain layer 2: tracker learning', () => {
  it('watches, then drops cookies on 3 sites, then blocks on repeat', () => {
    const m = new Map<string, TrackerRecord>();
    const [a, b, c, d, e, f] = sites(6) as [string, string, string, string, string, string];
    expect(observe(m, 'trk.net', a, 'cookie', 1)).toBe(false);
    observe(m, 'trk.net', b, 'cookie', 2);
    expect(state(m, 'trk.net')).toBe('watch');
    expect(observe(m, 'trk.net', c, 'cookie', 3)).toBe(true);
    expect(state(m, 'trk.net')).toBe('cookie');
    for (const s of [d, e, f]) observe(m, 'trk.net', s, 'cookie', 4);
    // One kind of signal is not enough to block.
    expect(state(m, 'trk.net')).toBe('cookie');
    expect(observe(m, 'trk.net', a, 'id-param', 5)).toBe(true);
    expect(learnedDomains(m.values())).toEqual({ cookie: [], block: ['trk.net'] });
  });

  it('never learns first parties, protected or platform domains', () => {
    const m = new Map<string, TrackerRecord>();
    observe(m, 'a.com', 'a.com', 'cookie', 1);
    observe(m, 'stripe.com', 'a.com', 'cookie', 1);
    observe(m, 'youtube.com', 'a.com', 'cookie', 1);
    expect(m.size).toBe(0);
  });

  it('keeps needed CDNs at cookie-only', () => {
    const m = new Map<string, TrackerRecord>();
    for (const s of sites(8)) {
      observe(m, 'amazonaws.com', s, 'cookie', 1);
      observe(m, 'amazonaws.com', s, 'id-param', 1);
    }
    expect(state(m, 'amazonaws.com')).toBe('cookie');
  });

  it('forgets after 60 days and keeps at most 2,000 by last use', () => {
    const m = new Map<string, TrackerRecord>();
    observe(m, 'old.net', 'a.com', 'cookie', 0);
    for (let i = 0; i <= MAX_TRACKERS; i++) observe(m, `t${i}.net`, 'a.com', 'cookie', 10 + i);
    const now = TRACKER_TTL_MS + 5;
    const dropped = prune(m, now);
    expect(m.has('old.net')).toBe(false);
    expect(m.has('t0.net')).toBe(false);
    expect(m.size).toBe(MAX_TRACKERS);
    expect(dropped.map((r) => r.domain)).toEqual(['old.net', 't0.net']);
  });

  it('tells IDs from ordinary query values', () => {
    expect(looksLikeId('a8F3kL9qZ2xV7mN4pR1t')).toBe(true);
    expect(looksLikeId('1.2.3')).toBe(false);
    expect(looksLikeId('1700000000000000')).toBe(false);
    expect(looksLikeId('aaaaaaaaaaaaaaaa1')).toBe(false);
    expect(looksLikeId('international-news')).toBe(false);
    expect(hasIdParam('https://t.net/p?uid=a8F3kL9qZ2xV7mN4pR1t&v=2')).toBe(true);
    expect(hasIdParam('https://cdn.net/app.js?v=12')).toBe(false);
  });
});

describe('AX-Brain: learning ad servers from hidden ads', () => {
  it('never takes the image server the page also shows its own pictures from', () => {
    // hurriyet.com.tr hides a box with i4.hurimg.com images while its photos come from i2.hurimg.com.
    expect(
      adServerDomains(
        'hurriyet.com.tr',
        ['https://i4.hurimg.com/', 'https://ads.adsrv.net/', 'https://www.hurriyet.com.tr/'],
        ['https://i2.hurimg.com/'],
      ),
    ).toEqual(['adsrv.net']);
  });
  it('blocks a server whose ads were hidden on 3 sites, and unlearns a site that broke', () => {
    const m = new Map<string, TrackerRecord>();
    expect(observe(m, 'adsrv.net', 'a.com', 'ad', 1)).toBe(false);
    observe(m, 'adsrv.net', 'a.com', 'ad', 2);
    observe(m, 'adsrv.net', 'b.com', 'ad', 3);
    expect(state(m, 'adsrv.net')).toBe('watch');
    expect(observe(m, 'adsrv.net', 'c.com', 'ad', 4)).toBe(true);
    expect(state(m, 'adsrv.net')).toBe('block');
    expect(learnedDomains(m.values()).block).toEqual(['adsrv.net']);

    expect(unlearnAds(m, 'b.com')).toEqual({ touched: ['adsrv.net'], changed: true });
    expect(state(m, 'adsrv.net')).toBe('watch');
    expect(unlearnAds(m, 'zzz.com')).toEqual({ touched: [], changed: false });
  });

  it('never learns shared hosts, platforms or CDNs from ads', () => {
    const m = new Map<string, TrackerRecord>();
    for (const site of ['a.com', 'b.com', 'c.com', 'd.com']) {
      for (const d of ['i0.wp.com', 'imgur.com', 'googleapis.com', 'amazon.com', 'jsdelivr.net']) {
        observe(m, d, site, 'ad', 1);
      }
    }
    expect(learnedDomains(m.values()).block).toEqual([]);
  });

  it('keeps a stored record without ad sites working', () => {
    const r: TrackerRecord = {
      domain: 'old.net',
      sites: ['a.com'],
      signals: ['cookie'],
      firstSeen: 1,
      lastSeen: 1,
    };
    expect(stateOf(r)).toBe('watch');
  });
});

describe('AX-Brain: learning from picked ads', () => {
  const pick = (links: string[], sources: string[] = [], textLength = 0) => ({
    links,
    sources,
    shown: [],
    textLength,
  });
  const none = () => false;

  it('learns where a picked banner leads and who served it, never the page itself', () => {
    expect(
      pickedDomains(
        'film.example',
        pick(
          ['https://go.bet-site.example/r?id=1', 'https://www.film.example/next'],
          ['https://cdn.bannerhost.example/b.gif'],
        ),
        none,
      ),
    ).toEqual(['bet-site.example', 'bannerhost.example']);
  });

  it('learns nothing from a box of page content: long text or links to many sites', () => {
    expect(pickedDomains('a.example', pick(['https://bet.example/'], [], 301), none)).toEqual([]);
    const many = ['b', 'c', 'd', 'e'].map((s) => `https://${s}.example/`);
    expect(pickedDomains('a.example', pick(many), none)).toEqual([]);
  });

  it('never learns well-known sites, shared hosts or sign-in hosts', () => {
    const known = (d: string) => d === 'shop.example';
    expect(
      pickedDomains(
        'a.example',
        pick([
          'https://shop.example/item',
          'https://accounts.google.com/x',
          'https://youtube.com/watch?v=1',
        ]),
        known,
      ),
    ).toEqual([]);
  });
});
