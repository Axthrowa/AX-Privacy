import type { UiSettings } from './ui.ts';
import type { ListStats } from '../engines/adblock/network.ts';
import type { PopupMode } from '../engines/popup/click.ts';
import type { StatsView } from '../engines/core/stats.ts';
import type { RiskReport } from '../engines/security/heuristics.ts';
import type { SkipMode, SponsorCategory } from './sponsor.ts';

export type { StatsView };

export type Theme = 'dark' | 'light' | 'system';

export type DefaultLevel = 'optimal' | 'full';

export interface SiteProfile {
  /** Network + cosmetic filters initiated by this site. Off does not lift page (document) blocks. */
  network: boolean;
  /** Fingerprint scripts, consent auto-reject, third-party cookie stripping. */
  privacy: boolean;
  /** YouTube / Twitch video scripts. */
  video: boolean;
  /** Page-blocking security lists for this destination. Off is an explicit allow. */
  security: boolean;
  /** Element hiding: the lists' site rules and the picker's. */
  cosmetic: boolean;
  /** Lists' `+js()` scriptlets. */
  scriptlets: boolean;
  /** Generic hiding: rules that name no site, matched against every page's classes and ids. */
  generic: boolean;
  /** AX-Brain's own hiding of ads the lists missed. */
  brain: boolean;
}

export interface SettingsExport {
  nexus: 1;
  exportedAt: string;
  settings: Omit<Settings, 'isBrave'>;
  stats?: import('../engines/core/stats.ts').StatsDump;
}

export interface UserListRef {
  url: string;
  enabled: boolean;
}

/** off; standard: canvas and audio readback noise; strict: also WebGL GPU strings and hardware. */
export type FingerprintLevel = 'off' | 'standard' | 'strict';

export interface PrivacySettings {
  /** Strip Cookie/Set-Cookie on third-party requests (DNR modifyHeaders). */
  blockThirdPartyCookies: boolean;
  /** Let autoconsent click "reject" on cookie banners it recognizes. */
  cookieAutoReject: boolean;
  fingerprint: FingerprintLevel;
  /** Send the Global Privacy Control signal: `Sec-GPC` header and `navigator.globalPrivacyControl`. */
  gpc: boolean;
  /** Follow known tracking redirects locally, so links go straight to their target. */
  cleanLinks: boolean;
  /** Drop cookies of hosts that pages need but that also track (see `engines/core/cdn-cookies.ts`). */
  cdnCookies: boolean;
  /** Keep WebRTC to the public address sites already see: no local or behind-VPN addresses. */
  hideLocalIps: boolean;
  /** Report US English and UTC instead of the real language and time zone. */
  hideLocale: boolean;
  /** Turn off the browser's own ad APIs: Topics, Protected Audience and ad measurement. */
  browserAdApis: boolean;
  /** Third parties may not ask for detailed device data (Client Hints); requests carry none. */
  limitClientHints: boolean;
  /** Facebook and X posts and Disqus comments load only after a click on their placeholder. */
  clickToLoad: boolean;
  /** Paranoid: scripts from other sites are blocked except on `scriptSites`. */
  blockThirdPartyScripts: boolean;
  /** Sites (eTLD+1) allowed to load scripts from other sites while those are blocked. */
  scriptSites: string[];
  /**
   * When a tab closes, cookies and site storage go for every site without an open tab, except
   * `keepSiteData` and sites whose privacy protection is off. Chromium only (`excludeOrigins`).
   */
  clearSiteData: boolean;
  /** Sites (eTLD+1) whose cookies and storage are never cleared. */
  keepSiteData: string[];
  /**
   * Per-page host lists and daily counters. They need a listener on every request, which keeps the
   * service worker awake while any page loads, so they are off unless asked for.
   */
  detailedReports: boolean;
  /**
   * AX-Brain learns trackers from what third parties do across sites. It reads the headers of every
   * response and keeps site names on this device, so it runs only when asked for.
   */
  learnTrackers: boolean;
}

export interface VideoSettings {
  /** Strip ad schedules from YouTube player responses (MAIN-world script on YouTube only). */
  youtubeAds: boolean;
  /** Remove stitched ads from Twitch playlists inside the player's own worker. */
  twitchAds: boolean;
  /** Outline ad cards YouTube still shows, with a "Sponsorlu" label (CSS only). */
  markSponsored: boolean;
  /** Hide those ad cards entirely instead (takes precedence over marking). */
  hideSponsored: boolean;
  /** Press the player's own "Skip" button as soon as it shows. */
  autoSkipAds: boolean;
  /** Beta: ad handling for other sites' players (JW Player, HLS ad breaks, pre-roll videos). */
  genericPlayers: boolean;
  /** Load embedded YouTube players from youtube-nocookie.com (DNR host transform). */
  nocookieEmbeds: boolean;
  /** Mute and darken the player while YouTube or Twitch shows an ad that cannot be removed. */
  adMute: boolean;
  /** Play YouTube ads that cannot be removed at 16x, so they end in seconds. Detectable; opt-in. */
  adSpeedUp: boolean;
  /** Use SponsorBlock data, looked up by a 4-character hash prefix. */
  sponsorSkip: boolean;
  /** What happens to each SponsorBlock category while sponsorSkip is on. */
  sponsorModes: Record<SponsorCategory, SkipMode>;
  /** Channels ("@handle" or channel ID) where nothing is skipped or muted on its own; buttons stay. */
  sponsorChannels: string[];
}

/** What SponsorBlock asks for a segment: skip it, mute it, a whole-video label, or one moment. */
export type SegmentAction = 'skip' | 'mute' | 'full' | 'poi' | 'chapter';

/** How often YouTube showed its ad blocker warning, and when last (ms since epoch). */
export interface YoutubeWarnings {
  count: number;
  last: number | null;
}

/** A SponsorBlock segment of a video, in seconds: [start, end). */
export interface Segment {
  start: number;
  end: number;
  category: SponsorCategory;
  action: SegmentAction;
  /** Video length the segment was submitted for; 0 if unknown. */
  duration: number;
}

/** A segment with the user's mode for its category. */
export interface PlanSegment extends Segment {
  mode: SkipMode;
}

/** What the YouTube page gets: segments of categories not switched off, and the channel exceptions. */
export interface SegmentPlan {
  segments: PlanSegment[];
  channels: string[];
}

/** Global switches for the in-page shields, as in the v4 popup. */
export interface ShieldSettings {
  /** Cosmetic filters and the AX-Brain scanner: hide ad slots on pages. */
  cosmetic: boolean;
  /** Pop-up, pop-under, same-tab redirect, push prompt and leave-prompt guards. */
  popups: boolean;
  /** How much proof the pop-up guard needs before it blocks a window. */
  popupMode: PopupMode;
  /** Say so on the page when a window a button opens is blocked. */
  popupNotice: boolean;
}

export interface Settings {
  version: 7;
  /** Sites paused for a while, to the time the pause ends. Paused sites without one stay paused. */
  pauseUntil: Record<string, number>;
  /** Download newer versions of the packaged lists every 12 hours. */
  autoUpdateLists: boolean;
  /** Global protection switch. */
  enabled: boolean;
  /** Sites (eTLD+1 or IP) where protection is paused. */
  pausedSites: string[];
  /** Sites (eTLD+1 or IP) that may open windows; only clear pop-unders are stopped there. */
  popupAllow: string[];
  /** Show on the icon how many different addresses were blocked on the page. */
  badgeCount: boolean;
  /** Enabled built-in filter list IDs (see `filters/catalog.ts`). */
  enabledLists: string[];
  /** User filter rules, network and cosmetic, one per line. */
  customRules: string;
  /** Filter lists the user subscribed to by URL. */
  userLists: UserListRef[];
  /** Set from an extension page via `navigator.brave.isBrave()`; null until detected. */
  isBrave: boolean | null;
  privacy: PrivacySettings;
  video: VideoSettings;
  theme: Theme;
  ui: UiSettings;
  shields: ShieldSettings;
  /** Advanced mode: dynamic filtering rules `site target type action` (engines/core/matrix.ts). */
  matrix: { on: boolean; rules: string[] };
  /** Per-site module switches. Missing site = the default level. Paused sites override this. */
  siteProfiles: Record<string, SiteProfile>;
  /** Level of every site without its own profile: 'full' adds generic hiding and AX-Brain. */
  defaultLevel: DefaultLevel;
}

export interface HostReport {
  host: string;
  thirdParty: boolean;
  loaded: number;
  /** Failed with ERR_BLOCKED_BY_CLIENT: this or another extension, or Brave Shields. */
  blocked: number;
}

export interface ConsentReport {
  cmp: string;
  /** null while the opt-out is still running. */
  result: boolean | null;
}

/** What the AX-Brain ad scanner hid on the current page, and why. */
export interface BrainReport {
  count: number;
  /** Scorer reason -> how many hidden elements had it. */
  reasons: Record<string, number>;
  /** Set while the user has AX-Brain switched off on this site. */
  pausedUntil: number | null;
}

export interface TabReport {
  site: string | null;
  url: string | null;
  hosts: HostReport[];
  consent: ConsentReport | null;
  brain: BrainReport | null;
  /** Hosts of the windows blocked on this page; '' for a window without an address. */
  popups: string[];
  /** The user reloaded this page twice in a row moments ago: something on it may not work. */
  reloaded: boolean;
  /** The number on the icon. */
  blocked: number;
  risk: RiskReport;
}

export interface PopupState {
  enabled: boolean;
  site: string | null;
  paused: boolean;
  isBrave: boolean | null;
}

export interface RejectedLine {
  line: string;
  reason: string;
}

export interface CustomRulesResult {
  network: number;
  cosmetic: number;
  rejected: RejectedLine[];
}

export interface BuiltinListView {
  /** Not refreshed by the periodic update, only by a new extension version. */
  buildOnly: boolean;
  id: string;
  name: string;
  category: string;
  homepage: string;
  license: string;
  enabled: boolean;
  /** Enabled in the browser; false for an enabled list the shared rule pool had no room for. */
  active: boolean;
  version: string | null;
  builtAt: string | null;
  /** When the periodic update last brought a newer copy for this version; null if never. */
  updatedAt: number | null;
  /** Country code of a regional list; null for worldwide ones. */
  region: string | null;
  stats: ListStats | null;
}

export interface UserListView extends UserListRef {
  fetchedAt: number | null;
  error: string | null;
  stats: ListStats | null;
  /** Rules dropped because the dynamic rule quota was full. */
  truncated: number;
}

export interface ListUpdateStatus {
  at: number;
  added: number;
  removed: number;
  /** Lists that had something new. */
  changed: string[];
  /** List id to why its download was refused; it keeps what it had. */
  errors: Record<string, string>;
}

export interface ListsView {
  updates: { auto: boolean; status: ListUpdateStatus | null };
  builtin: BuiltinListView[];
  user: UserListView[];
  /** `getAvailableStaticRuleCount()`: rules this extension can still enable from the shared pool. */
  availableStaticRules: number;
  dynamicRules: number;
  maxDynamicRules: number;
}

/** A procedural selector the content script evaluates itself. */
export interface ExtendedRule {
  ast: unknown;
  id: number;
  attribute?: string;
  directive?: unknown;
}
