import { describe, expect, it } from 'vitest';
import { DEFAULT_SPONSOR_MODES } from '../shared/sponsor.ts';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SITE_PROFILE,
  exportSettings,
  importSettings,
  isValidListUrl,
  normalizeSettings,
} from '../storage/settings.ts';

describe('normalizeSettings', () => {
  it('returns defaults for empty or corrupt storage', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('garbage')).toEqual(DEFAULT_SETTINGS);
    expect(
      normalizeSettings({ enabled: 'yes', pausedSites: 'a.com', isBrave: 1, enabledLists: 'x' }),
    ).toEqual(DEFAULT_SETTINGS);
  });

  it('enables every built-in list except the cookie-banner list by default', () => {
    expect(DEFAULT_SETTINGS.enabledLists).toEqual([
      'easylist',
      'easyprivacy',
      'ublock',
      'ublock-unbreak',
      'ublock-quick-fixes',
      'brave-unbreak',
      'ublock-privacy',
      'pgl',
      'adguard-tr',
      'adguard-urltracking',
      'ublock-badware',
      'ublock-resource-abuse',
      'urlhaus',
      'ax-compat',
    ]);
  });

  it('switches on lists added in version 3 once, and respects a later choice', () => {
    const old = normalizeSettings({ version: 2, enabledLists: ['easylist'] });
    expect(old.enabledLists).toContain('ublock-unbreak');
    expect(old.enabledLists).not.toContain('ublock');
    const v3 = normalizeSettings({ version: 3, enabledLists: ['easylist'] });
    expect(v3.enabledLists).toEqual(['easylist', 'ublock-resource-abuse', 'ax-compat']);
    const v5 = normalizeSettings({ version: 5, enabledLists: ['easylist'] });
    expect(v5.enabledLists).toEqual(['easylist', 'ax-compat']);
    const later = normalizeSettings({ version: 6, enabledLists: ['easylist'] });
    expect(later.enabledLists).toEqual(['easylist']);
  });

  it('blocks third-party cookies and keeps every privacy feature that can break sites off', () => {
    expect(DEFAULT_SETTINGS.privacy).toEqual({
      blockThirdPartyCookies: true,
      cookieAutoReject: true,
      fingerprint: 'standard',
      gpc: true,
      cleanLinks: true,
      cdnCookies: true,
      hideLocalIps: true,
      hideLocale: false,
      browserAdApis: true,
      limitClientHints: true,
      clickToLoad: false,
      blockThirdPartyScripts: false,
      scriptSites: [],
      clearSiteData: false,
      keepSiteData: [],
      detailedReports: false,
      learnTrackers: false,
    });
    expect(
      normalizeSettings({
        privacy: { blockThirdPartyCookies: 'yes', cookieAutoReject: false, fingerprint: 'max' },
      }).privacy,
    ).toEqual({ ...DEFAULT_SETTINGS.privacy, cookieAutoReject: false });
  });

  it('keeps valid fields, dedupes and sorts sites, drops invalid ones', () => {
    expect(
      normalizeSettings({
        version: 6,
        enabled: false,
        pausedSites: ['b.com', 'a.com', 'b.com', '*.evil', 5],
        enabledLists: ['ublock', 'nope', 'easylist'],
        customRules: '||ads.example^',
        userLists: [
          { url: 'https://lists.example/a.txt', enabled: false },
          { url: 'https://lists.example/a.txt' },
          { url: 'http://insecure.example/b.txt' },
          { url: 'http://127.0.0.1:8080/c.txt' },
          null,
        ],
        isBrave: true,
      }),
    ).toEqual({
      version: 8,
      autoUpdateLists: true,
      pauseUntil: {},
      enabled: false,
      pausedSites: ['a.com', 'b.com'],
      enabledLists: ['easylist', 'ublock'],
      customRules: '||ads.example^',
      userLists: [
        { url: 'https://lists.example/a.txt', enabled: false },
        { url: 'http://127.0.0.1:8080/c.txt', enabled: true },
      ],
      isBrave: true,
      privacy: DEFAULT_SETTINGS.privacy,
      video: DEFAULT_SETTINGS.video,
      theme: 'dark',
      shields: { cosmetic: true, popups: true, popupMode: 'balanced', popupNotice: true },
      ui: { accent: 'blue', compact: false, hiddenCards: [] },
      popupAllow: [],
      badgeCount: true,
      matrix: { on: false, rules: [] },
      siteProfiles: {},
      defaultLevel: 'full',
    });
  });

  it('keeps a valid pop-up mode and allowed sites, and drops the rest', () => {
    const s = normalizeSettings({
      shields: { popupMode: 'strict' },
      popupAllow: ['b.com', '*://x/*', 'b.com', 5],
    });
    expect(s.shields.popupMode).toBe('strict');
    expect(s.popupAllow).toEqual(['b.com']);
    expect(normalizeSettings({ shields: { popupMode: 'max' } }).shields.popupMode).toBe('balanced');
  });

  it('turns ad removal in YouTube and other players and marking on by default, the rest off', () => {
    expect(DEFAULT_SETTINGS.video).toEqual({
      youtubeAds: true,
      twitchAds: true,
      markSponsored: true,
      hideSponsored: false,
      autoSkipAds: true,
      genericPlayers: true,
      nocookieEmbeds: false,
      adMute: false,
      adSpeedUp: false,
      sponsorSkip: true,
      sponsorModes: DEFAULT_SPONSOR_MODES,
      sponsorChannels: [],
    });
    expect(
      normalizeSettings({
        video: {
          youtubeAds: false,
          nocookieEmbeds: 'yes',
          sponsorSkip: true,
          sponsorModes: { intro: 'auto', hook: 'loud', bogus: 'auto' },
          sponsorChannels: ['https://www.youtube.com/@SomeChannel/videos', 'nope', 7],
          x: 1,
        },
      }).video,
    ).toEqual({
      youtubeAds: false,
      twitchAds: true,
      markSponsored: true,
      hideSponsored: false,
      autoSkipAds: true,
      genericPlayers: true,
      nocookieEmbeds: false,
      adMute: false,
      adSpeedUp: false,
      sponsorSkip: true,
      sponsorModes: { ...DEFAULT_SPONSOR_MODES, intro: 'auto' },
      sponsorChannels: ['@somechannel'],
    });
  });

  it('turns sponsor skipping on once for profiles from before version 8', () => {
    const off = { sponsorSkip: false };
    expect(normalizeSettings({ version: 7, video: off }).video.sponsorSkip).toBe(true);
    // Turned off again after the upgrade, it stays off.
    expect(normalizeSettings({ version: 8, video: off }).video.sponsorSkip).toBe(false);
  });

  it('turns third-party cookie blocking on once for profiles from before version 7', () => {
    const off = { blockThirdPartyCookies: false };
    expect(normalizeSettings({ version: 6, privacy: off }).privacy.blockThirdPartyCookies).toBe(
      true,
    );
    expect(normalizeSettings({ version: 7, privacy: off }).privacy.blockThirdPartyCookies).toBe(
      false,
    );
  });

  it('turns the player layer on once for profiles from before version 5', () => {
    const off = { genericPlayers: false };
    expect(normalizeSettings({ version: 4, video: off }).video.genericPlayers).toBe(true);
    expect(normalizeSettings({ version: 5, video: off }).video.genericPlayers).toBe(false);
  });

  it('migrates version 1 element-hiding rules into custom rules', () => {
    const s = normalizeSettings({
      version: 1,
      enabled: true,
      pausedSites: [],
      customCosmetic: '##.ad',
    });
    expect(s.customRules).toBe('##.ad');
    expect(s.enabledLists).toEqual(DEFAULT_SETTINGS.enabledLists);
    expect(s).not.toHaveProperty('customCosmetic');
  });

  it('keeps a valid theme and falls back to dark', () => {
    expect(normalizeSettings({ theme: 'light' }).theme).toBe('light');
    expect(normalizeSettings({ theme: 'neon' }).theme).toBe('dark');
  });

  it('exports settings without the Brave flag and imports only our envelope', () => {
    const s = normalizeSettings({ enabled: false, theme: 'light', isBrave: true });
    const bag = exportSettings(s);
    expect(bag.nexus).toBe(1);
    expect(bag.settings).not.toHaveProperty('isBrave');
    expect(bag.settings.enabled).toBe(false);
    const current = normalizeSettings({ isBrave: false });
    expect(importSettings(bag, current)).toMatchObject({
      enabled: false,
      theme: 'light',
      isBrave: false,
    });
    expect(importSettings({ enabled: false }, current)).toBeNull();
    expect(importSettings({ nexus: 1, settings: { enabled: false } }, current)?.enabled).toBe(
      false,
    );
    expect(
      normalizeSettings({
        siteProfiles: { 'a.com': { network: false }, 'bad site': { network: false } },
      }).siteProfiles,
    ).toEqual({
      'a.com': {
        ...DEFAULT_SITE_PROFILE,
        network: false,
        privacy: true,
        video: true,
        security: true,
      },
    });
  });

  it('does not share default arrays between calls', () => {
    const a = normalizeSettings(undefined);
    a.pausedSites.push('x.com');
    a.enabledLists.pop();
    const b = normalizeSettings(undefined);
    expect(b.pausedSites).toEqual([]);
    expect(b.enabledLists).toEqual(DEFAULT_SETTINGS.enabledLists);
  });
});

describe('isValidListUrl', () => {
  it('accepts https and local http only', () => {
    expect(isValidListUrl('https://example.com/list.txt')).toBe(true);
    expect(isValidListUrl('http://localhost:3000/l.txt')).toBe(true);
    expect(isValidListUrl('http://example.com/list.txt')).toBe(false);
    expect(isValidListUrl('file:///C:/list.txt')).toBe(false);
    expect(isValidListUrl('javascript:alert(1)')).toBe(false);
    expect(isValidListUrl('not a url')).toBe(false);
    expect(isValidListUrl(`https://e.com/${'a'.repeat(2048)}`)).toBe(false);
  });
});

describe('site profiles', () => {
  it('keeps every site, however many', () => {
    const siteProfiles = Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [`s${i}.example`, { network: false }]),
    );
    expect(Object.keys(normalizeSettings({ siteProfiles }).siteProfiles)).toHaveLength(60);
  });
});
