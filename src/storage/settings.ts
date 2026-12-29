import { BUILTIN_IDS, BUILTIN_LISTS } from '../filters/catalog.ts';
import type { PopupMode } from '../engines/popup/click.ts';
import { matrixLine, parseMatrix } from '../engines/core/matrix.ts';
import { isFingerprintLevel, isPopupMode, isTheme } from '../shared/messages.ts';
import type {
  PopupState,
  PrivacySettings,
  Settings,
  SettingsExport,
  SiteProfile,
  UserListRef,
  VideoSettings,
} from '../shared/types.ts';
import { isValidSite, siteList } from '../shared/site.ts';
import { siteKey } from '../shared/url.ts';
import { DEFAULT_UI, normalizeUi } from '../shared/ui.ts';
import { isDefaultLevel, LEVEL_LAYERS } from '../shared/site-level.ts';
import { channelList, DEFAULT_SPONSOR_MODES, sponsorModes } from '../shared/sponsor.ts';

const KEY = 'settings';
/** Lists added in settings version 3; older profiles get them switched on once. */
const ADDED_IN_V3 = [
  'ublock-unbreak',
  'ublock-quick-fixes',
  'brave-unbreak',
  'ublock-privacy',
  'pgl',
];

/** Lists added in settings version 4. */
const ADDED_IN_V4 = ['ublock-resource-abuse'];

/** Lists added in settings version 6. */
const ADDED_IN_V6 = ['ax-compat'];

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  version: 8,
  autoUpdateLists: true,
  pauseUntil: {},
  enabled: true,
  pausedSites: [],
  popupAllow: [],
  badgeCount: true,
  enabledLists: BUILTIN_LISTS.filter((l) => l.defaultEnabled).map((l) => l.id),
  customRules: '',
  userLists: [],
  isBrave: null,
  privacy: {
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
  },
  video: {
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
    sponsorModes: { ...DEFAULT_SPONSOR_MODES },
    sponsorChannels: [],
  },
  theme: 'dark',
  ui: { ...DEFAULT_UI },
  shields: { cosmetic: true, popups: true, popupMode: 'balanced', popupNotice: true },
  matrix: { on: false, rules: [] },
  siteProfiles: {},
  defaultLevel: 'full',
};

export const DEFAULT_SITE_PROFILE: SiteProfile = {
  network: true,
  privacy: true,
  video: true,
  security: true,
  cosmetic: true,
  scriptlets: true,
  generic: true,
  brain: true,
};

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const record = (raw: unknown) =>
  (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

function normalizeVideo(raw: unknown): VideoSettings {
  const d = DEFAULT_SETTINGS.video;
  const r = record(raw);
  return {
    youtubeAds: bool(r.youtubeAds, d.youtubeAds),
    twitchAds: bool(r.twitchAds, d.twitchAds),
    markSponsored: bool(r.markSponsored, d.markSponsored),
    hideSponsored: bool(r.hideSponsored, d.hideSponsored),
    autoSkipAds: bool(r.autoSkipAds, d.autoSkipAds),
    genericPlayers: bool(r.genericPlayers, d.genericPlayers),
    nocookieEmbeds: bool(r.nocookieEmbeds, d.nocookieEmbeds),
    adMute: bool(r.adMute, d.adMute),
    adSpeedUp: bool(r.adSpeedUp, d.adSpeedUp),
    sponsorSkip: bool(r.sponsorSkip, d.sponsorSkip),
    sponsorModes: sponsorModes(r.sponsorModes),
    sponsorChannels: channelList(r.sponsorChannels),
  };
}

function normalizePrivacy(raw: unknown): PrivacySettings {
  const d = DEFAULT_SETTINGS.privacy;
  const r = record(raw);
  return {
    blockThirdPartyCookies: bool(r.blockThirdPartyCookies, d.blockThirdPartyCookies),
    cookieAutoReject: bool(r.cookieAutoReject, d.cookieAutoReject),
    fingerprint: isFingerprintLevel(r.fingerprint) ? r.fingerprint : d.fingerprint,
    gpc: bool(r.gpc, d.gpc),
    cleanLinks: bool(r.cleanLinks, d.cleanLinks),
    cdnCookies: bool(r.cdnCookies, d.cdnCookies),
    browserAdApis: bool(r.browserAdApis, d.browserAdApis),
    limitClientHints: bool(r.limitClientHints, d.limitClientHints),
    clickToLoad: bool(r.clickToLoad, d.clickToLoad),
    blockThirdPartyScripts: bool(r.blockThirdPartyScripts, d.blockThirdPartyScripts),
    scriptSites: siteList(r.scriptSites),
    clearSiteData: bool(r.clearSiteData, d.clearSiteData),
    keepSiteData: siteList(r.keepSiteData),
    hideLocalIps: bool(r.hideLocalIps, d.hideLocalIps),
    hideLocale: bool(r.hideLocale, d.hideLocale),
    detailedReports: bool(r.detailedReports, d.detailedReports),
    learnTrackers: bool(r.learnTrackers, d.learnTrackers),
  };
}

export function defaultSettings(): Settings {
  return structuredClone(DEFAULT_SETTINGS) as Settings;
}

export function isValidListUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 2048) return false;
  try {
    const u = new URL(url);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    return u.protocol === 'https:' || (u.protocol === 'http:' && local);
  } catch {
    return false;
  }
}

function normalizeUserLists(raw: unknown): UserListRef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: UserListRef[] = [];
  for (const item of raw) {
    const r = item as Partial<UserListRef> | null;
    if (!r || !isValidListUrl(r.url) || seen.has(r.url)) continue;
    seen.add(r.url);
    out.push({ url: r.url, enabled: r.enabled !== false });
  }
  return out;
}

/**
 * Coerces whatever is in storage into valid settings; unknown or corrupt fields fall back to
 * defaults. Version 1 stored only element-hiding rules, in `customCosmetic`. Version 3 added lists.
 */
export function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as Partial<Record<keyof Settings | 'customCosmetic', unknown>>;
  const wanted = Array.isArray(r.enabledLists)
    ? [
        ...(r.enabledLists as unknown[]),
        ...((r.version as number) < 3 ? ADDED_IN_V3 : []),
        ...((r.version as number) < 4 ? ADDED_IN_V4 : []),
        ...((r.version as number) < 6 ? ADDED_IN_V6 : []),
      ]
    : null;
  const customRules =
    typeof r.customRules === 'string'
      ? r.customRules
      : typeof r.customCosmetic === 'string'
        ? r.customCosmetic
        : '';
  const video = normalizeVideo(r.video);
  const privacy = normalizePrivacy(r.privacy);
  // Version 8 skips sponsor segments for everyone; it was off unless chosen before.
  if (typeof r.version === 'number' && r.version < 8) video.sponsorSkip = true;
  // Version 7 blocks third-party cookies for everyone; it was off unless chosen before.
  if (typeof r.version === 'number' && r.version < 7) privacy.blockThirdPartyCookies = true;
  // Version 5 turned the player layer on for everyone; it was an opt-in beta before.
  if (typeof r.version === 'number' && r.version < 5) video.genericPlayers = true;
  return {
    version: 8,
    autoUpdateLists: bool(r.autoUpdateLists, d.autoUpdateLists),
    pauseUntil: Object.fromEntries(
      Object.entries(record(r.pauseUntil)).filter(
        (e): e is [string, number] => isValidSite(e[0]) && typeof e[1] === 'number',
      ),
    ),
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    pausedSites: Array.isArray(r.pausedSites)
      ? [...new Set(r.pausedSites.filter(isValidSite))].sort()
      : [],
    popupAllow: siteList(r.popupAllow),
    badgeCount: bool(r.badgeCount, d.badgeCount),
    enabledLists: wanted
      ? BUILTIN_LISTS.map((l) => l.id).filter((id) => wanted.includes(id) && BUILTIN_IDS.has(id))
      : d.enabledLists,
    customRules,
    userLists: normalizeUserLists(r.userLists),
    isBrave: typeof r.isBrave === 'boolean' ? r.isBrave : null,
    privacy,
    video,
    theme: isTheme(r.theme) ? r.theme : d.theme,
    ui: normalizeUi(r.ui),
    shields: {
      cosmetic: bool(record(r.shields).cosmetic, d.shields.cosmetic),
      popups: bool(record(r.shields).popups, d.shields.popups),
      popupMode: isPopupMode(record(r.shields).popupMode)
        ? (record(r.shields).popupMode as PopupMode)
        : d.shields.popupMode,
      popupNotice: bool(record(r.shields).popupNotice, d.shields.popupNotice),
    },
    matrix: {
      on: bool(record(r.matrix).on, false),
      rules: Array.isArray(record(r.matrix).rules)
        ? parseMatrix(
            (record(r.matrix).rules as unknown[]).filter((l) => typeof l === 'string'),
          ).map(matrixLine)
        : [],
    },
    siteProfiles: normalizeProfiles(r.siteProfiles),
    defaultLevel: isDefaultLevel(r.defaultLevel) ? r.defaultLevel : 'full',
  };
}

export const PROFILE_KEYS: readonly (keyof SiteProfile)[] = [
  'network',
  'privacy',
  'video',
  'security',
  'cosmetic',
  'scriptlets',
  'generic',
  'brain',
];

/** What a site without its own profile gets: everything, minus what the default level leaves out. */
export const defaultProfile = (s: Pick<Settings, 'defaultLevel'>): SiteProfile => ({
  ...DEFAULT_SITE_PROFILE,
  ...LEVEL_LAYERS[s.defaultLevel],
});

/** A profile equal to the default is dropped: the site then follows the default level. */
export function mergedProfile(
  current: SiteProfile | undefined,
  patch: Partial<SiteProfile>,
  base: SiteProfile = DEFAULT_SITE_PROFILE,
): SiteProfile | null {
  const next = { ...base, ...current, ...patch };
  return PROFILE_KEYS.some((k) => next[k] !== base[k]) ? next : null;
}

function normalizeProfiles(raw: unknown): Record<string, SiteProfile> {
  const r = record(raw);
  const out: Record<string, SiteProfile> = {};
  for (const [site, v] of Object.entries(r)) {
    if (!isValidSite(site) || typeof v !== 'object' || v === null) continue;
    const p = v as Record<string, unknown>;
    const profile: SiteProfile = { ...DEFAULT_SITE_PROFILE };
    for (const k of PROFILE_KEYS) if (typeof p[k] === 'boolean') profile[k] = p[k];
    // An all-on profile is kept: under the optimal default it means "full on this site".
    out[site] = profile;
  }
  return out;
}

export function exportSettings(s: Settings): SettingsExport {
  const { isBrave, ...rest } = s;
  void isBrave;
  return { nexus: 1, exportedAt: new Date().toISOString(), settings: rest };
}

/** Accepts only our own export envelope. The machine's Brave flag is not taken from the file. */
export function importSettings(raw: unknown, current: Settings): Settings | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<SettingsExport>;
  if (r.nexus !== 1 || typeof r.settings !== 'object' || r.settings === null) return null;
  return { ...normalizeSettings(r.settings), isBrave: current.isBrave };
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(KEY);
  return normalizeSettings(stored[KEY]);
}

/** What the toolbar popup shows first, for the page at `url`. */
export function popupState(s: Settings, url: string): PopupState {
  const site = siteKey(url);
  return {
    enabled: s.enabled,
    site,
    paused: site !== null && s.pausedSites.includes(site),
    isBrave: s.isBrave,
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: settings });
}
