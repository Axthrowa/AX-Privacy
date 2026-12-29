import { parseMessage } from '../shared/messages.ts';
import { createDefaultModel, MAX_DRIFT } from '../engines/brain/brain.ts';
import { describe, expect, it, vi } from 'vitest';
import type { NanoAvailability } from '../background/nano.ts';
import { createRouter, MAX_USER_LISTS, type SenderContext } from '../background/router.ts';
import type { ListsView, Segment, Settings } from '../shared/types.ts';
import { DEFAULT_SITE_PROFILE, defaultSettings } from '../storage/settings.ts';

function setup(initial: Partial<Settings> = {}) {
  let stored: Settings = { ...defaultSettings(), ...initial };
  const deps = {
    updateLists: vi.fn(async () => undefined),
    schedulePauseEnd: vi.fn(async () => undefined),
    startPicker: vi.fn<(tabId: number) => Promise<void>>(async () => undefined),
    takePicker: vi.fn<(tabId: number) => Promise<boolean>>(async () => false),
    trainBrain: vi.fn<(features: number[]) => Promise<void>>(async () => undefined),
    learnPickedAd: vi.fn(async () => undefined),
    pickedAdCount: vi.fn(async () => 0),
    forgetPickedAds: vi.fn(async () => undefined),
    brainModel: vi.fn(async () => createDefaultModel()),
    brainPausedUntil: vi.fn<(site: string) => Promise<number | null>>(async () => null),
    brainHidden: vi.fn(async () => undefined),
    brainPause: vi.fn<(tabId: number) => Promise<void>>(async () => undefined),
    brainReset: vi.fn(async () => undefined),
    brainBroke: vi.fn(async () => undefined),
    brainPausedSites: vi.fn(async () => [{ site: 'a.example', until: 1 }]),
    brainUnpause: vi.fn<(site: string) => Promise<void>>(async () => undefined),
    brainTrackers: vi.fn(async () => []),
    brainSignal: vi.fn(async () => undefined),
    brainAdSources: vi.fn(async () => undefined),
    miner: vi.fn(async () => undefined),
    login: vi.fn(async () => ({ block: false, reasons: [] })),
    allowLogin: vi.fn(async () => undefined),
    brainNano: vi.fn<() => Promise<{ on: boolean; availability: NanoAvailability }>>(async () => ({
      on: false,
      availability: 'unavailable',
    })),
    brainAsk: vi.fn(async () => true),
    brainSetNano: vi.fn<(on: boolean) => Promise<void>>(async () => undefined),
    brainSetThreshold: vi.fn<(t: number) => Promise<void>>(async () => undefined),
    brainForgetTracker: vi.fn<(domain: string) => Promise<void>>(async () => undefined),
    brainImport: vi.fn(async () => undefined),
    load: vi.fn(async () => structuredClone(stored)),
    save: vi.fn(async (s: Settings) => {
      stored = structuredClone(s);
    }),
    apply: vi.fn(async () => undefined),
    applyFilters: vi.fn(async () => undefined),
    listsView: vi.fn(
      async (s: Settings) => ({ enabledLists: s.enabledLists }) as unknown as ListsView,
    ),
    refreshUserList: vi.fn(async () => undefined),
    forgetUserList: vi.fn(async () => undefined),
    customRulesReport: vi.fn(async () => ({ network: 0, cosmetic: 0, rejected: [] })),
    cosmeticStart: vi.fn(async () => [{ id: 1, ast: {} }]),
    cosmeticDom: vi.fn(async () => []),
    noteUserOpen: vi.fn(),
    countPopupOpen: vi.fn(async () => 1),
    popupBlocked: vi.fn(async () => undefined),
    tabReport: vi.fn(async () => ({
      site: null,
      url: null,
      hosts: [],
      consent: null,
      brain: null,
      popups: [],
      reloaded: false,
      blocked: 0,
      risk: { level: 'none' as const, findings: [], official: null },
    })),
    consent: vi.fn(async () => null),
    proceed: vi.fn(async () => undefined),
    pageList: vi.fn(async (): Promise<string | null> => 'Özel kurallar'),
    insecurePassword: vi.fn(async () => undefined),
    pageEvent: vi.fn(async () => undefined),
    passwordElsewhere: vi.fn<(tabId: number, host: string) => Promise<void>>(async () => undefined),
    supportScam: vi.fn<(tabId: number) => Promise<void>>(async () => undefined),
    embedsLoaded: vi.fn(async (tabId: number) => tabId === 9),
    loadEmbeds: vi.fn(async () => undefined),
    youtubeWarned: vi.fn(async () => undefined),
    youtubeWarnings: vi.fn(async () => ({ count: 2, last: 5 })),
    sponsorSegments: vi.fn(async (): Promise<Segment[]> => [
      { start: 1, end: 5, category: 'sponsor', action: 'skip', duration: 0 },
      { start: 8, end: 9, category: 'hook', action: 'skip', duration: 0 },
    ]),
    statsView: vi.fn(async () => ({
      days: [],
      totals: {
        ads: 0,
        trackers: 0,
        security: 0,
        other: 0,
        pages: 0,
        popups: 0,
        consent: 0,
        requests: 0,
      },
      topHosts: [],
      events: [],
    })),
    clearStats: vi.fn(async () => ({
      days: [],
      totals: {
        ads: 0,
        trackers: 0,
        security: 0,
        other: 0,
        pages: 0,
        popups: 0,
        consent: 0,
        requests: 0,
      },
      topHosts: [],
      events: [],
    })),
    exportSettings: vi.fn((s: Settings) => ({
      nexus: 1 as const,
      exportedAt: 't',
      settings: { ...s, isBrave: undefined } as never,
    })),
    restoreStats: vi.fn(async () => undefined),
    importSettings: vi.fn((raw: unknown, current: Settings) => {
      const r = raw as { nexus?: number; settings?: Partial<Settings> };
      if (r.nexus !== 1 || !r.settings) return null;
      return { ...current, ...r.settings };
    }),
  };
  return { route: createRouter(deps), deps, get: () => stored };
}

const ui: SenderContext = { kind: 'ui', url: 'chrome-extension://x/popup.html' };
const page = (url: string, tabUrl = url): SenderContext => ({ kind: 'content', url, tabUrl });

describe('router', () => {
  it('lets a page allow pop-ups for its own tab only, and never from a private window', async () => {
    const { route, get } = setup();
    const frame = page('https://frame.other.example/', 'https://www.shop.example/a');
    await route({ type: 'popup/allowHere', allowed: true }, { ...frame, incognito: true });
    expect(get().popupAllow).toEqual([]);
    await route({ type: 'popup/allowHere', allowed: true }, frame);
    await route({ type: 'popup/allowHere', allowed: true }, frame);
    expect(get().popupAllow).toEqual(['shop.example']);
    await route({ type: 'popup/allowHere', allowed: false }, frame);
    expect(get().popupAllow).toEqual([]);
    await route({ type: 'popup/allowHere', allowed: true }, frame);
    await expect(
      route({ type: 'popup/setAllowed', site: 'evil.example', allowed: true }, frame),
    ).rejects.toThrow();
    await route({ type: 'popup/setAllowed', site: 'shop.example', allowed: false }, ui);
    expect(get().popupAllow).toEqual([]);
  });

  it('allows a site once the user opened its blocked windows twice', async () => {
    const { route, deps, get } = setup();
    const shop = { ...page('https://www.shop.example/a'), tabId: 3 };
    const open = { type: 'popup/openBlocked' as const, url: 'https://id.example/x' };
    expect(await route(open, shop)).toEqual({ allowed: false });
    expect(deps.noteUserOpen).toHaveBeenCalledWith(shop.tabId, open.url);
    deps.countPopupOpen.mockResolvedValue(2);
    // A private window leaves no trace, and a frame cannot speak for the site around it.
    expect(await route(open, { ...shop, incognito: true })).toEqual({ allowed: false });
    const frame = { ...shop, url: 'https://frame.other.example/' };
    expect(await route(open, frame)).toEqual({ allowed: false });
    expect(deps.countPopupOpen).toHaveBeenCalledTimes(1);
    expect(get().popupAllow).toEqual([]);
    expect(await route(open, shop)).toEqual({ allowed: true });
    expect(get().popupAllow).toEqual(['shop.example']);
    // After "Undo" the count has moved on, so the site is not allowed again behind the user's back.
    await route({ type: 'popup/allowHere', allowed: false }, shop);
    deps.countPopupOpen.mockResolvedValue(3);
    expect(await route(open, shop)).toEqual({ allowed: false });
    expect(get().popupAllow).toEqual([]);
  });

  it('reports popup state for the current site', async () => {
    const { route } = setup({ pausedSites: ['example.com'] });
    await expect(
      route({ type: 'popup/state', url: 'https://www.example.com/a' }, ui),
    ).resolves.toEqual({
      enabled: true,
      site: 'example.com',
      paused: true,
      isBrave: null,
    });
  });

  it('pauses and resumes a site, applying only control state', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'site/setPaused', site: 'b.com', paused: true }, ui);
    await route({ type: 'site/setPaused', site: 'a.com', paused: true }, ui);
    await route({ type: 'site/setPaused', site: 'a.com', paused: true }, ui);
    expect(get().pausedSites).toEqual(['a.com', 'b.com']);
    await route({ type: 'site/setPaused', site: 'b.com', paused: false }, ui);
    expect(get().pausedSites).toEqual(['a.com']);
    expect(deps.apply).toHaveBeenCalledTimes(4);
    expect(deps.applyFilters).not.toHaveBeenCalled();
  });

  it('stores a site profile and drops an all-on one', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'site/setProfile', site: 'a.com', profile: { network: false } }, ui);
    expect(get().siteProfiles['a.com']).toEqual({
      ...DEFAULT_SITE_PROFILE,
      network: false,
      privacy: true,
      video: true,
      security: true,
    });
    expect(deps.apply).toHaveBeenCalledOnce();
    await route({ type: 'site/setProfile', site: 'a.com', profile: { network: true } }, ui);
    expect(get().siteProfiles).toEqual({});
  });

  it('serializes concurrent updates without losing writes', async () => {
    const { route, get } = setup();
    await Promise.all(
      ['a.com', 'b.com', 'c.com', 'd.com'].map((site) =>
        route({ type: 'site/setPaused', site, paused: true }, ui),
      ),
    );
    expect(get().pausedSites).toEqual(['a.com', 'b.com', 'c.com', 'd.com']);
  });

  it('keeps working after a failed apply', async () => {
    const { route, deps, get } = setup();
    deps.apply.mockRejectedValueOnce(new Error('quota'));
    await expect(route({ type: 'global/set', enabled: false }, ui)).rejects.toThrow('quota');
    await route({ type: 'site/setPaused', site: 'a.com', paused: true }, ui);
    expect(get().pausedSites).toEqual(['a.com']);
  });

  it('stores custom rules and applies filters, not control state', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'rules/setCustom', text: '##.ad\n||ads.example^' }, ui);
    expect(get().customRules).toBe('##.ad\n||ads.example^');
    expect(deps.applyFilters).toHaveBeenCalledOnce();
    expect(deps.apply).not.toHaveBeenCalled();
    expect(deps.customRulesReport).toHaveBeenCalledWith(get());
  });

  it('saves one picked rule only after the popup started the picker, in the top frame', async () => {
    let armed = false;
    const { route, deps, get } = setup();
    deps.startPicker.mockImplementation(async () => {
      armed = true;
    });
    deps.takePicker.mockImplementation(async () => {
      const was = armed;
      armed = false;
      return was;
    });
    const content = {
      kind: 'content',
      url: 'https://a.example/',
      tabUrl: 'https://a.example/',
      tabId: 5,
      frameId: 0,
    } as SenderContext;
    const msg = { type: 'picker/add', selector: '.ad' } as const;

    await expect(route(msg, content)).rejects.toThrow('başlatılmamış');
    expect(get().customRules).toBe('');
    await expect(route({ type: 'picker/start', tabId: 5 }, content)).rejects.toThrow('not allowed');

    await route({ type: 'picker/start', tabId: 5 }, ui);
    await expect(route({ type: 'picker/add', selector: '.a{}' }, content)).rejects.toThrow('kural');
    await expect(route(msg, { ...content, frameId: 3 })).rejects.toThrow('başlatılmamış');
    expect(armed).toBe(true);
    await route(msg, content);
    expect(get().customRules).toBe('a.example##.ad');
    expect(deps.applyFilters).toHaveBeenCalled();
    await expect(route(msg, content)).rejects.toThrow('başlatılmamış');
  });

  it('serves the AX-Brain model only where protection is on', async () => {
    const { route, deps } = setup();
    const content = { kind: 'content', url: 'https://a.example/' } as SenderContext;
    // lastUpdated is a timestamp, so only the learned part is compared.
    expect(await route({ type: 'brain/model' }, content)).toMatchObject({
      model: { weights: createDefaultModel().weights, bias: createDefaultModel().bias },
      // Kept by the page, which then answers itself on the site's next pages.
      root: 'a.example',
      site: 'a.example',
    });
    deps.load.mockResolvedValue({ ...(await deps.load()), pausedSites: ['a.example'] });
    expect(await route({ type: 'brain/model' }, content)).toBeNull();
  });

  it('tells the page about Gemini Nano only when on and ready, and asks only where AX-Brain runs', async () => {
    const { route, deps } = setup();
    const content = { kind: 'content', url: 'https://a.example/' } as SenderContext;
    const q = { type: 'brain/ask', text: 'Casino', hosts: ['bet.net'], width: 300, height: 250 };
    expect(await route({ type: 'brain/model' }, content)).toMatchObject({ nano: false });
    deps.brainNano.mockResolvedValue({ on: true, availability: 'available' });
    expect(await route({ type: 'brain/model' }, content)).toMatchObject({ nano: true });
    expect(await route(q as never, content)).toBe(true);
    deps.load.mockResolvedValue({
      ...(await deps.load()),
      siteProfiles: { 'a.example': { ...DEFAULT_SITE_PROFILE, brain: false } },
    });
    expect(await route(q as never, content)).toBeNull();
    expect(deps.brainAsk).toHaveBeenCalledTimes(1);
  });

  it('records a cross-site password form from the top frame only', async () => {
    const { route, deps } = setup();
    const content = {
      kind: 'content',
      url: 'https://a.example/',
      tabUrl: 'https://a.example/',
      tabId: 2,
      frameId: 0,
    } as SenderContext;
    await route(
      { type: 'security/passwordElsewhere', host: 'evil.test' },
      { ...content, frameId: 4 },
    );
    expect(deps.passwordElsewhere).not.toHaveBeenCalled();
    await route({ type: 'security/passwordElsewhere', host: 'evil.test' }, content);
    expect(deps.passwordElsewhere).toHaveBeenCalledWith(2, 'evil.test');
    await route({ type: 'security/supportScam' }, { ...content, frameId: 4 });
    expect(deps.supportScam).not.toHaveBeenCalled();
    await route({ type: 'security/supportScam' }, content);
    expect(deps.supportScam).toHaveBeenCalledWith(2);
  });

  it('judges a sign-in form in a frame by the frame and the page around it', async () => {
    const { route, deps } = setup();
    const frame = {
      kind: 'content',
      url: 'https://form.example/login',
      tabUrl: 'https://page.example/',
      tabId: 2,
      frameId: 4,
    } as SenderContext;
    await route({ type: 'security/login', brand: null }, frame);
    expect(deps.login).toHaveBeenCalledWith(
      2,
      'https://form.example/login',
      'https://page.example/',
      null,
    );
    await route({ type: 'security/allowLogin' }, frame);
    expect(deps.allowLogin).toHaveBeenCalledWith([
      'https://form.example/login',
      'https://page.example/',
    ]);
  });

  it('rests AX-Brain on a site the user paused, and keeps hide reports private', async () => {
    const { route, deps } = setup();
    const content = {
      kind: 'content',
      url: 'https://a.example/x',
      tabUrl: 'https://a.example/x',
      tabId: 3,
    } as SenderContext;
    deps.brainPausedUntil.mockResolvedValue(Date.now() + 1000);
    expect(await route({ type: 'brain/model' }, content)).toBeNull();
    expect(deps.brainPausedUntil).toHaveBeenCalledWith('a.example');

    const features = new Array<number>(12).fill(0);
    await route({ type: 'brain/hidden', reasons: ['iab-dimension'], features }, content);
    expect(deps.brainHidden).toHaveBeenLastCalledWith(
      3,
      'https://a.example/x',
      ['iab-dimension'],
      features,
    );
    await route(
      { type: 'brain/hidden', reasons: ['iab-dimension'], features },
      { ...content, incognito: true },
    );
    expect(deps.brainHidden).toHaveBeenLastCalledWith(
      3,
      'https://a.example/x',
      ['iab-dimension'],
      null,
    );

    await expect(route({ type: 'brain/pause', tabId: 3 }, content)).rejects.toThrow('not allowed');
    await route({ type: 'brain/pause', tabId: 3 }, ui);
    expect(deps.brainPause).toHaveBeenCalledWith(3);
  });

  it('lets only the extension UI read, import and unpause the AX-Brain model', async () => {
    const { route, deps } = setup();
    const content = { kind: 'content', url: 'https://a.example/', tabId: 3 } as SenderContext;
    await expect(route({ type: 'brain/info' }, content)).rejects.toThrow('not allowed');
    const info = (await route({ type: 'brain/info' }, ui)) as { paused: unknown[] };
    expect(info.paused).toEqual([{ site: 'a.example', until: 1 }]);

    await expect(route({ type: 'brain/import', model: { weights: [1] } }, ui)).rejects.toThrow();
    expect(deps.brainImport).not.toHaveBeenCalled();
    const wild = { ...createDefaultModel(), weights: new Array<number>(12).fill(99), bias: 50 };
    await route({ type: 'brain/import', model: wild }, ui);
    expect(deps.brainImport).toHaveBeenCalledWith(
      expect.objectContaining({
        weights: createDefaultModel().weights.map((w) => Math.min(4, w + MAX_DRIFT)),
        bias: createDefaultModel().bias + MAX_DRIFT,
      }),
    );

    await route({ type: 'brain/setThreshold', threshold: 0.8 }, ui);
    expect(deps.brainSetThreshold).toHaveBeenCalledWith(0.8);

    await route({ type: 'brain/unpause', site: 'a.example' }, ui);
    expect(deps.brainUnpause).toHaveBeenCalledWith('a.example');

    await expect(
      route({ type: 'brain/forgetTracker', domain: 'trk.net' }, content),
    ).rejects.toThrow('not allowed');
    await route({ type: 'brain/forgetTracker', domain: 'trk.net' }, ui);
    expect(deps.brainForgetTracker).toHaveBeenCalledWith('trk.net');
  });

  it('rests AX-Brain on the site when a page rolls its hides back', async () => {
    const { route, deps } = setup();
    const content = {
      kind: 'content',
      url: 'https://a.example/x',
      tabUrl: 'https://a.example/x',
      tabId: 3,
    } as SenderContext;
    await route({ type: 'brain/broke', reason: 'empty-content' }, content);
    expect(deps.brainBroke).toHaveBeenCalledWith(3, 'https://a.example/x', false);
    await route({ type: 'brain/broke', reason: 'user' }, { ...content, incognito: true });
    expect(deps.brainBroke).toHaveBeenLastCalledWith(3, 'https://a.example/x', true);
  });

  it('trains AX-Brain from a saved pick, never in a private window', async () => {
    const { route, deps } = setup();
    deps.takePicker.mockImplementation(async () => true);
    const features = new Array<number>(12).fill(0).map((_, i) => (i === 4 ? 1 : 0));
    const content = {
      kind: 'content',
      url: 'https://a.example/',
      tabUrl: 'https://a.example/',
      tabId: 5,
      frameId: 0,
    } as SenderContext;
    const pick = { links: ['https://bet.example/x'], sources: [], shown: [], textLength: 0 };
    await route(
      { type: 'picker/add', selector: '.ad', features, pick },
      { ...content, incognito: true },
    );
    expect(deps.trainBrain).not.toHaveBeenCalled();
    expect(deps.learnPickedAd).not.toHaveBeenCalled();
    await route({ type: 'picker/add', selector: '.ad2', features, pick }, content);
    expect(deps.trainBrain).toHaveBeenCalledWith(features);
    expect(deps.learnPickedAd).toHaveBeenCalledWith('https://a.example/', pick);
  });

  it('pauses a site for a while and brings protection back by itself', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'site/pauseBriefly', site: 'a.example', minutes: 30 }, ui);
    expect(get().pausedSites).toEqual(['a.example']);
    expect(deps.schedulePauseEnd).toHaveBeenCalledExactlyOnceWith(get().pauseUntil['a.example']);

    await route({ type: 'site/expirePauses' }, ui);
    expect(get().pausedSites).toEqual(['a.example']);

    vi.useFakeTimers({ now: Date.now() + 30 * 60_000 + 1 });
    try {
      await route({ type: 'site/expirePauses' }, ui);
    } finally {
      vi.useRealTimers();
    }
    expect(get().pausedSites).toEqual([]);
    expect(get().pauseUntil).toEqual({});
  });

  it('keeps a pause the user chose, even over a temporary one', async () => {
    const { route, get } = setup();
    await route({ type: 'site/pauseBriefly', site: 'a.example', minutes: 30 }, ui);
    await route({ type: 'site/setPaused', site: 'a.example', paused: true }, ui);
    expect(get().pauseUntil).toEqual({});
    await route({ type: 'site/expirePauses' }, ui);
    expect(get().pausedSites).toEqual(['a.example']);
  });

  it('removes one custom rule, and only from the extension UI', async () => {
    const { route, deps, get } = setup({ customRules: 'a.example##.x\nb.example##.y' });
    await expect(
      route({ type: 'rules/removeLine', line: 'a.example##.x' }, page('https://a.example/')),
    ).rejects.toThrow('not allowed');
    await route({ type: 'rules/removeLine', line: 'a.example##.x' }, ui);
    expect(get().customRules).toBe('b.example##.y');
    expect(deps.applyFilters).toHaveBeenCalled();
  });

  it('toggles built-in lists and rejects unknown ids', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'lists/setEnabled', id: 'ublock', enabled: false }, ui);
    expect(get().enabledLists).not.toContain('ublock');
    expect(get().enabledLists).toContain('easylist');
    await route({ type: 'lists/setEnabled', id: 'ublock', enabled: true }, ui);
    expect(get().enabledLists).toContain('ublock');
    await expect(
      route({ type: 'lists/setEnabled', id: 'evil', enabled: true }, ui),
    ).rejects.toThrow();
    expect(deps.applyFilters).toHaveBeenCalledTimes(2);
    // A list also brings page scripts (`+js()` rows, allowed pop-up sites).
    expect(deps.apply).toHaveBeenCalledTimes(2);
  });

  it('adds, toggles and removes user lists', async () => {
    const { route, deps, get } = setup();
    const url = 'https://lists.example/l.txt';
    await route({ type: 'userList/add', url }, ui);
    await route({ type: 'userList/add', url }, ui);
    expect(get().userLists).toEqual([{ url, enabled: true }]);
    expect(deps.refreshUserList).toHaveBeenCalledOnce();
    await route({ type: 'userList/setEnabled', url, enabled: false }, ui);
    expect(get().userLists).toEqual([{ url, enabled: false }]);
    await route({ type: 'userList/remove', url }, ui);
    expect(get().userLists).toEqual([]);
    expect(deps.forgetUserList).toHaveBeenCalledWith(url);
  });

  it('refuses insecure list URLs and too many lists', async () => {
    const { route } = setup({
      userLists: Array.from({ length: MAX_USER_LISTS }, (_, i) => ({
        url: `https://l.example/${i}`,
        enabled: true,
      })),
    });
    await expect(route({ type: 'userList/add', url: 'http://l.example/x' }, ui)).rejects.toThrow();
    await expect(route({ type: 'userList/add', url: 'https://l.example/new' }, ui)).rejects.toThrow(
      'En fazla',
    );
  });

  it('refreshes every user list, then re-applies filters once', async () => {
    const { route, deps } = setup({
      userLists: [
        { url: 'https://a.example/l', enabled: true },
        { url: 'https://b.example/l', enabled: false },
      ],
    });
    await route({ type: 'userList/refresh' }, ui);
    expect(deps.refreshUserList).toHaveBeenCalledTimes(2);
    expect(deps.applyFilters).toHaveBeenCalledOnce();
  });

  it('serves cosmetic rules to content scripts only on protected top-level sites', async () => {
    const { route, deps } = setup({ pausedSites: ['paused.com'] });
    await expect(route({ type: 'cosmetic/start' }, page('https://ok.com/'))).resolves.toEqual({
      extended: [{ id: 1, ast: {} }],
    });
    await expect(
      route({ type: 'cosmetic/start' }, page('https://ads.net/frame', 'https://paused.com/')),
    ).resolves.toEqual({ extended: [] });
    await expect(
      route({ type: 'cosmetic/dom', classes: ['ad'], ids: [], hrefs: [] }, page('https://ok.com/')),
    ).resolves.toEqual({ extended: [] });
    expect(deps.cosmeticStart).toHaveBeenCalledOnce();
    expect(deps.cosmeticDom).toHaveBeenCalledOnce();
  });

  it('drops generic hiding, and all hiding, where the site profile says so', async () => {
    const { route, deps } = setup({
      siteProfiles: {
        'gen.com': { ...DEFAULT_SITE_PROFILE, generic: false },
        'cos.com': { ...DEFAULT_SITE_PROFILE, cosmetic: false },
      },
    });
    await route({ type: 'cosmetic/start' }, page('https://gen.com/'));
    expect(deps.cosmeticStart).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      false,
    );
    await expect(
      route(
        { type: 'cosmetic/dom', classes: ['ad'], ids: [], hrefs: [] },
        page('https://gen.com/'),
      ),
    ).resolves.toEqual({ extended: [] });
    expect(deps.cosmeticDom).not.toHaveBeenCalled();
    await expect(route({ type: 'cosmetic/start' }, page('https://cos.com/'))).resolves.toEqual({
      extended: [],
    });
    expect(deps.cosmeticStart).toHaveBeenCalledOnce();
  });

  it('sets a site level: off pauses, the others set the page layers', async () => {
    const { route } = setup();
    let s = (await route({ type: 'site/setLevel', site: 'a.com', level: 'basic' }, ui)) as Settings;
    expect(s.siteProfiles['a.com']).toMatchObject({
      network: true,
      cosmetic: false,
      scriptlets: false,
      generic: false,
      brain: false,
    });
    s = (await route({ type: 'site/setLevel', site: 'a.com', level: 'off' }, ui)) as Settings;
    expect(s.pausedSites).toContain('a.com');
    expect(s.siteProfiles['a.com']?.cosmetic).toBe(false);
    s = (await route({ type: 'site/setLevel', site: 'a.com', level: 'full' }, ui)) as Settings;
    expect(s.pausedSites).not.toContain('a.com');
    // All layers on again: nothing left to store.
    expect(s.siteProfiles['a.com']).toBeUndefined();
  });

  it('sets the all-sites level; a site keeps its own level only where it differs', async () => {
    const { route } = setup();
    expect(parseMessage({ type: 'settings/setDefaultLevel', level: 'basic' })).toBeNull();
    expect(parseMessage({ type: 'settings/setDefaultLevel', level: 'optimal' })).not.toBeNull();
    let s = (await route({ type: 'settings/setDefaultLevel', level: 'optimal' }, ui)) as Settings;
    expect(s.defaultLevel).toBe('optimal');
    s = (await route({ type: 'site/setLevel', site: 'a.com', level: 'full' }, ui)) as Settings;
    expect(s.siteProfiles['a.com']).toMatchObject({ brain: true, generic: true });
    s = (await route({ type: 'site/setLevel', site: 'a.com', level: 'optimal' }, ui)) as Settings;
    expect(s.siteProfiles['a.com']).toBeUndefined();
  });

  it('records explicit new-tab clicks against the sending tab', async () => {
    const { route, deps } = setup();
    await route(
      { type: 'popup/userOpen', url: 'https://x.example/' },
      { ...page('https://ok.com/'), tabId: 7 },
    );
    expect(deps.noteUserOpen).toHaveBeenCalledWith(7, 'https://x.example/');
  });

  it('serves nothing while protection is globally off', async () => {
    const { route, deps } = setup({ enabled: false });
    await expect(route({ type: 'cosmetic/start' }, page('https://ok.com/'))).resolves.toEqual({
      extended: [],
    });
    expect(deps.cosmeticStart).not.toHaveBeenCalled();
  });

  it('merges privacy settings and applies control state', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'privacy/set', privacy: { fingerprint: 'strict' } }, ui);
    await route({ type: 'privacy/set', privacy: { blockThirdPartyCookies: true } }, ui);
    expect(get().privacy).toMatchObject({
      blockThirdPartyCookies: true,
      cookieAutoReject: true,
      fingerprint: 'strict',
    });
    expect(deps.apply).toHaveBeenCalledTimes(2);
    expect(deps.applyFilters).not.toHaveBeenCalled();
  });

  it('merges video settings and applies control state', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'video/set', video: { nocookieEmbeds: true } }, ui);
    expect(get().video).toMatchObject({ youtubeAds: true, nocookieEmbeds: true, adMute: false });
    expect(deps.apply).toHaveBeenCalledOnce();
    await expect(
      route({ type: 'video/set', video: { youtubeAds: false } }, page('https://evil.com/')),
    ).rejects.toThrow('not allowed');
  });

  it('looks up sponsor segments only when SponsorBlock is on and the site is protected', async () => {
    const msg = { type: 'video/segments', videoId: 'dQw4w9WgXcQ' } as const;
    const yt = page('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const off = setup({ video: { ...defaultSettings().video, sponsorSkip: false } });
    const none = { segments: [], channels: [] };
    await expect(off.route(msg, yt)).resolves.toEqual(none);
    expect(off.deps.sponsorSegments).not.toHaveBeenCalled();

    const video = { ...defaultSettings().video, sponsorSkip: true, sponsorChannels: ['@x'] };
    const on = setup({ video });
    // hook is off by default, so only the sponsor segment comes back, with its mode.
    await expect(on.route(msg, yt)).resolves.toEqual({
      segments: [
        { start: 1, end: 5, category: 'sponsor', action: 'skip', duration: 0, mode: 'auto' },
      ],
      channels: ['@x'],
    });
    expect(on.deps.sponsorSegments).toHaveBeenCalledWith('dQw4w9WgXcQ');

    const paused = setup({ video, pausedSites: ['youtube.com'] });
    await expect(paused.route(msg, yt)).resolves.toEqual(none);
    expect(paused.deps.sponsorSegments).not.toHaveBeenCalled();
  });

  it('records consent reports only when enabled, on protected sites, for the sender tab', async () => {
    const msg = {
      type: 'consent/msg',
      msg: { type: 'popupFound', cmp: 'Onetrust' },
    } as const;
    const ctx = { ...page('https://ok.com/'), tabId: 3, frameId: 0 };
    const off = setup({ privacy: { ...defaultSettings().privacy, cookieAutoReject: false } });
    await expect(off.route(msg, ctx)).resolves.toBeNull();
    expect(off.deps.consent).not.toHaveBeenCalled();

    const on = setup({
      pausedSites: ['paused.com'],
      privacy: { ...defaultSettings().privacy, cookieAutoReject: true },
    });
    await expect(on.route(msg, { ...ctx, ...page('https://paused.com/') })).resolves.toBeNull();
    await expect(on.route(msg, ctx)).resolves.toBeNull();
    expect(on.deps.consent).toHaveBeenCalledExactlyOnceWith(msg.msg, { tabId: 3 });
  });

  it('lets the warning page proceed, and records http password fields from top frames', async () => {
    const { route, deps } = setup();
    await route({ type: 'security/proceed', url: 'https://bad.example/' }, ui);
    expect(deps.proceed).toHaveBeenCalledWith('https://bad.example/');
    deps.pageList.mockResolvedValueOnce(null);
    await expect(
      route({ type: 'security/proceed', url: 'https://ok.example/' }, ui),
    ).rejects.toThrow('listesinde değil');
    expect(deps.proceed).toHaveBeenCalledOnce();

    const msg = { type: 'security/insecurePassword' } as const;
    await route(msg, { ...page('http://login.example/'), tabId: 4, frameId: 0 });
    await route(msg, { ...page('https://login.example/'), tabId: 4, frameId: 0 });
    await route(msg, { ...page('http://frame.example/'), tabId: 4, frameId: 2 });
    expect(deps.insecurePassword).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('passes page events on from the top frame of a tab only', async () => {
    const { route, deps } = setup();
    const top = { ...page('https://news.example/a'), tabId: 4, frameId: 0 };
    await route({ type: 'page/event', event: 'reloaded' }, top);
    await route({ type: 'page/event', event: 'leaving', to: 'https://ad.example/' }, top);
    await route({ type: 'page/event', event: 'shown' }, { ...top, frameId: 3 });
    await route({ type: 'page/event', event: 'shown' }, page('https://news.example/a'));
    expect(deps.pageEvent.mock.calls).toEqual([
      [4, 'https://news.example/a', 'reloaded', undefined],
      [4, 'https://news.example/a', 'leaving', 'https://ad.example/'],
    ]);
  });

  it('lets embeds through per tab only while click-to-load is on for the site', async () => {
    const off = setup();
    const ctx = { ...page('https://news.example/'), tabId: 4, frameId: 0 };
    expect(await off.route({ type: 'embed/status' }, ctx)).toEqual({ blocked: false });
    await off.route({ type: 'embed/load' }, ctx);
    expect(off.deps.loadEmbeds).not.toHaveBeenCalled();

    const { route, deps } = setup({
      privacy: { ...defaultSettings().privacy, clickToLoad: true },
      pausedSites: ['paused.example'],
    });
    expect(await route({ type: 'embed/status' }, ctx)).toEqual({ blocked: true });
    expect(await route({ type: 'embed/status' }, { ...ctx, tabId: 9 })).toEqual({
      blocked: false,
    });
    const paused = { ...page('https://paused.example/'), tabId: 5, frameId: 0 };
    expect(await route({ type: 'embed/status' }, paused)).toEqual({ blocked: false });
    await route({ type: 'embed/load' }, paused);
    await route({ type: 'embed/load' }, ctx);
    expect(deps.loadEmbeds).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('serves stats and imports only a valid backup', async () => {
    const { route, deps, get } = setup();
    await route({ type: 'stats/get', days: 7 }, ui);
    expect(deps.statsView).toHaveBeenCalledWith(7);
    await route({ type: 'theme/set', theme: 'light' }, ui);
    expect(get().theme).toBe('light');
    expect(deps.apply).not.toHaveBeenCalled();
    await route({ type: 'badge/set', count: false }, ui);
    expect(get().badgeCount).toBe(false);
    // Redraws the number on every tab.
    expect(deps.apply).toHaveBeenCalledTimes(1);
    await expect(route({ type: 'settings/import', data: { enabled: false } }, ui)).rejects.toThrow(
      'Geçersiz',
    );
    await route(
      {
        type: 'settings/import',
        data: { nexus: 1, settings: { enabled: false }, stats: { rows: [], events: [] } },
      },
      ui,
    );
    expect(get().enabled).toBe(false);
    expect(deps.restoreStats).toHaveBeenCalledWith({ rows: [], events: [] });
    expect(deps.apply).toHaveBeenCalledTimes(2);
    expect(deps.applyFilters).toHaveBeenCalledOnce();
    await expect(route({ type: 'stats/get', days: 7 }, page('https://evil.com/'))).rejects.toThrow(
      'not allowed',
    );
  });

  it('downloads the lists of a restored backup', async () => {
    const { route, get, deps } = setup();
    const url = 'https://l.example/list.txt';
    await route(
      {
        type: 'settings/import',
        data: { nexus: 1, settings: { userLists: [{ url, enabled: true }] } },
      },
      ui,
    );
    expect(deps.refreshUserList).toHaveBeenCalledWith(url);
    expect(deps.applyFilters).toHaveBeenCalledTimes(2);
    expect(get().userLists).toEqual([{ url, enabled: true }]);
  });

  it('refuses privileged messages from content scripts', async () => {
    const { route, deps } = setup();
    await expect(
      route({ type: 'security/proceed', url: 'https://evil.com/' }, page('https://evil.com/')),
    ).rejects.toThrow('not allowed');
    await expect(
      route({ type: 'global/set', enabled: false }, page('https://evil.com/')),
    ).rejects.toThrow('not allowed');
    await expect(route({ type: 'settings/get' }, page('https://evil.com/'))).rejects.toThrow();
    await expect(
      route({ type: 'tab/report', tabId: 1 }, page('https://evil.com/')),
    ).rejects.toThrow();
    await expect(
      route({ type: 'privacy/set', privacy: { fingerprint: 'off' } }, page('https://evil.com/')),
    ).rejects.toThrow();
    await expect(
      route({ type: 'userList/add', url: 'https://evil.com/l' }, page('https://evil.com/')),
    ).rejects.toThrow('not allowed');
    expect(deps.save).not.toHaveBeenCalled();
  });
});
