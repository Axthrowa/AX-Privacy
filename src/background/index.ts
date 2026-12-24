import {
  CONTENT_SCRIPT_FILES,
  CONTROL_RULE_IDS,
  contentScripts,
  controlRules,
  isProtected,
  moduleOn,
  newFpSeed,
} from '../engines/core/control.ts';
import { BlockCount, forgetClosedTabs, pageOf, watchBlocked } from './block-count.ts';
import { createMenu, createShortcuts } from './shortcuts.ts';
import { parseMessage, senderKind, type Reply } from '../shared/messages.ts';
import type { ConsentReport, Settings, YoutubeWarnings } from '../shared/types.ts';
import { L } from '../shared/i18n.ts';
import { siteKey } from '../shared/url.ts';
import { exportSettings, importSettings, loadSettings, saveSettings } from '../storage/settings.ts';
import { parseStatsDump, StatsRecorder } from './stats.ts';
import { clearCosmeticCache, cosmeticDom, cosmeticStart, rememberMark } from './cosmetic.ts';
import { pageMark } from './page-mark.ts';
import { BRAIN_KEY } from '../engines/brain/local.ts';
import { SCRIPTLET_DELTA_KEY, updateBuiltinLists } from './list-updates.ts';
import {
  assessRisk,
  loginBlockers,
  officialGov,
  passwordTarget,
  TRUSTED_POPUP_SITES,
} from '../engines/security/heuristics.ts';
import { loginBrandMismatch } from '../engines/security/page-checks.ts';
import { forgetPickedAds, learnPickedAd, pickedAdCount } from './picked-ads.ts';
import {
  applyFilters,
  blockingList,
  compatPopups,
  customRulesReport,
  forgetFilterCaches,
  forgetUserList,
  listsView,
  refreshUserList,
} from './filters.ts';
import { handleConsent } from './consent.ts';
import { applyBrowserPrivacy, applyWebRtcPolicy } from './location.ts';
import { countPopupOpen, installPopupGuard, isPagePopup, noteUserOpen } from './popup-guard.ts';
import { createRouter } from './router.ts';
import { embedsLoaded, loadEmbeds } from './embeds.ts';
import { installSecurityGuard, proceed, wasProceeded } from './security.ts';
import { syncSiteDataCleanup } from './site-data.ts';
import { sponsorSegments } from './sponsor.ts';
import {
  brainPausedSites,
  brainPausedUntil,
  importBrain,
  loadBrain,
  setBrainThreshold,
  pauseBrain,
  trainBrain,
  trainBrainAll,
  unpauseBrain,
} from './brain.ts';
import { setTabReports, sessionStore, TabReports } from './tab-report.ts';
import { nanoAvailability, nanoJudge, nanoOn, setNano } from './nano.ts';
import {
  forgetAdSite,
  forgetAllTrackers,
  forgetTracker,
  installTrackerLearning,
  learnedFromNetwork,
  learnedTrackers,
  noteAdSources,
  notePageSignal,
  setNetworkLearning,
  trackerView,
  type LearnGate,
} from './trackers.ts';

const stats = new StatsRecorder();
const WARNINGS_KEY = 'youtubeWarnings';
const BADGE_COLOR = '#5f6368';
const GOV_COLOR = '#188038';

/** The government zone of an https address, or null: over http the page may not be the real one. */
function govZone(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' ? officialGov(u.hostname) : null;
  } catch {
    return null;
  }
}
const youtubeWarnings = async (): Promise<YoutubeWarnings> =>
  ((await chrome.storage.local.get(WARNINGS_KEY))[WARNINGS_KEY] as YoutubeWarnings | undefined) ?? {
    count: 0,
    last: null,
  };
const reports = new TabReports(sessionStore, (host) => stats.request(host));
const recordConsent = async (tabId: number, r: ConsentReport) => {
  await reports.consent(tabId, r);
  if (r.result === true) stats.consent();
};

const APPLY_KEY = 'applyFingerprint';

let learnGate: Promise<LearnGate> | null = null;
installTrackerLearning(
  () =>
    (learnGate ??= loadSettings().then((s) => ({
      on: s.enabled && s.shields.cosmetic,
      allows: (site: string) => moduleOn(s, site, 'brain') && moduleOn(s, site, 'network'),
    }))),
  () => void inQueue(async () => apply(await loadSettings())),
);
const FP_SEED_KEY = 'fpSeed';

function scriptsKey(scripts: chrome.scripting.RegisteredContentScript[]): string {
  return JSON.stringify(
    scripts.map((s) => ({
      id: s.id,
      js: s.js,
      css: s.css,
      matches: s.matches,
      excludeMatches: s.excludeMatches,
      world: s.world,
    })),
  );
}

const blockCount = new BlockCount(
  {
    get: async (k) => {
      const v = (await chrome.storage.session.get(k))[k] as Parameters<typeof JSON.stringify>[0];
      // A tab counting for the first time: a good moment to forget the ones that are gone.
      if (v === undefined) void forgetClosedTabs().catch(() => undefined);
      return v as never;
    },
    set: (k, v) => chrome.storage.session.set({ [k]: v }),
  },
  (tabId) =>
    void (async () => setBadge(await loadSettings(), await chrome.tabs.get(tabId)))()
      // The tab may be gone by now.
      .catch(() => undefined),
);
watchBlocked(blockCount);

// The worker hears of new pages from the page-events content script, not from navigation events,
// which fire on every page and would keep it awake for as long as pages keep opening.

/** Events that fire on every navigation are subscribed only when something will use them. */
function syncListeners(s: Settings): void {
  setTabReports(reports, s.enabled && s.privacy.detailedReports);
  setNetworkLearning(s.enabled && s.shields.cosmetic && s.privacy.learnTrackers);
  syncSiteDataCleanup(s, loadSettings);
}

/** Session storage is emptied when the browser closes, so each browser run gets a new seed. */
async function sessionFpSeed(): Promise<number[]> {
  const stored = (await chrome.storage.session.get(FP_SEED_KEY))[FP_SEED_KEY] as
    number[] | undefined;
  if (stored) return stored;
  const seed = newFpSeed(() => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 2 ** 32);
  await chrome.storage.session.set({ [FP_SEED_KEY]: seed });
  return seed;
}

async function apply(s: Settings): Promise<void> {
  const prev = ((await chrome.storage.session.get(APPLY_KEY))[APPLY_KEY] ?? {}) as {
    control?: string;
    scripts?: string;
  };
  learnGate = null;
  const rules = controlRules(s, await learnedTrackers());
  const control = JSON.stringify(rules);
  if (control !== prev.control) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: CONTROL_RULE_IDS,
      addRules: rules,
    });
  }
  const delta = (await chrome.storage.local.get(SCRIPTLET_DELTA_KEY))[SCRIPTLET_DELTA_KEY] as
    Record<string, string> | undefined;
  const scripts = contentScripts(
    s,
    await sessionFpSeed(),
    Object.keys(delta ?? {}).some((id) => s.enabledLists.includes(id)),
    [...(await compatPopups(s)), ...TRUSTED_POPUP_SITES],
  );
  const key = scriptsKey(scripts);
  if (key !== prev.scripts) {
    const registered = await chrome.scripting.getRegisteredContentScripts();
    if (registered.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: registered.map((r) => r.id) });
    }
    if (scripts.length > 0) await chrome.scripting.registerContentScripts(scripts);
  }
  await chrome.storage.session.set({ [APPLY_KEY]: { control, scripts: key } });
  await applyWebRtcPolicy(s).catch(() => undefined);
  await applyBrowserPrivacy(s).catch(() => undefined);
  syncListeners(s);
  // What a tab shows once the browser has cleared the icon of a page it left.
  await chrome.action.setBadgeText({ text: s.enabled ? '' : 'OFF' });
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((t) => setBadge(s, t)));
}

async function setBadge(s: Settings, tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  const site = siteKey(tab.url);
  const off = site !== null && !isProtected(s, site);
  // A fake-looking address gets a red "!" without the popup being opened.
  const mark = off || site === null ? '' : pageMark(tab.url ?? '');
  const warn = mark === 'warn' && moduleOn(s, site, 'security');
  // A government address gets a green check and says so on hover, also without the popup.
  const gov = !warn && mark === 'gov' && govZone(tab.url);
  const blocked = s.badgeCount ? await blockCount.count(tab.id, await pageOf(tab.id)) : 0;
  const text = off ? 'OFF' : warn ? '!' : gov ? '✓' : blocked > 0 ? String(blocked) : '';
  // The tab may close between query and update.
  await chrome.action.setBadgeText({ tabId: tab.id, text }).catch(() => undefined);
  await chrome.action
    .setBadgeBackgroundColor({
      tabId: tab.id,
      color: warn ? '#d93025' : gov ? GOV_COLOR : BADGE_COLOR,
    })
    .catch(() => undefined);
  await chrome.action
    .setTitle({
      tabId: tab.id,
      title: gov
        ? L(
            `AX Privacy — Resmi devlet sitesi (${gov})`,
            `AX Privacy — Official government site (${gov})`,
          )
        : (chrome.runtime.getManifest().action?.default_title ?? 'AX Privacy'),
    })
    .catch(() => undefined);
}

/** Hosts the user chose to sign in on despite the warning; ends with the browser session. */
const LOGIN_ALLOWED_KEY = 'axLoginAllowed';
const loginAllowed = async (): Promise<string[]> =>
  ((await chrome.storage.session.get(LOGIN_ALLOWED_KEY))[LOGIN_ALLOWED_KEY] as
    string[] | undefined) ?? [];
const NO_BLOCK = { block: false, reasons: [] };
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

// Startup and settings changes both rewrite the browser's rules: one at a time, so a stale
// startup pass cannot wipe rules a settings change just added.
let browserQueue: Promise<unknown> = Promise.resolve();
function inQueue(fn: () => Promise<void>): Promise<void> {
  const run = browserQueue.then(fn, fn);
  browserQueue = run.catch(() => undefined);
  return run;
}

const PICKER_KEY = 'pickerSession';
/** The user may take a while to choose; an abandoned session should not stay usable for long. */
const PICKER_MS = 10 * 60_000;

/** Pages use the new rules from their next load; open pages keep what they already have. */
const updateLists = async (): Promise<void> => {
  await updateBuiltinLists(() =>
    inQueue(async () => {
      forgetFilterCaches();
      const s = await loadSettings();
      await applyFilters(s);
      // New `+js()` rows and compatibility sites change which page scripts are registered.
      await apply(s);
      await clearCosmeticCache();
    }),
  );
};

const PAUSE_ALARM = 'site/pauseEnd';

/** A setting changed while this version's migration runs would be overwritten by it, so it waits. */
const route: ReturnType<typeof createRouter> = async (msg, ctx) => {
  await migrated;
  return router(msg, ctx);
};
const router = createRouter({
  updateLists,
  schedulePauseEnd: (at) => chrome.alarms.create(PAUSE_ALARM, { when: at }),
  startPicker: async (tabId) => {
    await chrome.storage.session.set({ [PICKER_KEY]: { tabId, until: Date.now() + PICKER_MS } });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [CONTENT_SCRIPT_FILES.picker],
    });
  },
  trainBrain,
  brainModel: loadBrain,
  brainPausedUntil,
  brainHidden: (tabId, url, reasons, features) =>
    reports.brainHidden(tabId, url, reasons, features),
  brainReset: async () => {
    await chrome.storage.local.remove(BRAIN_KEY);
    await forgetPickedAds();
    await forgetAllTrackers();
    await inQueue(async () => apply(await loadSettings()));
  },
  brainTrackers: trackerView,
  learnPickedAd,
  pickedAdCount,
  forgetPickedAds,
  brainSetThreshold: setBrainThreshold,
  // Availability needs the offscreen document; it is opened only once the user turned layer 3 on.
  brainNano: async () => {
    const on = await nanoOn();
    return { on, availability: on ? await nanoAvailability() : 'unavailable' };
  },
  brainAsk: nanoJudge,
  brainSetNano: setNano,
  brainSignal: notePageSignal,
  brainAdSources: noteAdSources,
  brainForgetTracker: async (domain) => {
    await forgetTracker(domain);
    await inQueue(async () => apply(await loadSettings()));
  },
  brainPausedSites,
  brainUnpause: unpauseBrain,
  brainImport: importBrain,
  brainBroke: async (tabId, url, incognito) => {
    const site = siteKey(url);
    if (!site) return;
    await pauseBrain(site);
    await forgetAdSite(site);
    const features = await reports.takeBrainFeatures(tabId);
    if (!incognito && features.length) await trainBrainAll(features, 0);
  },
  brainPause: async (tabId) => {
    const tab = await chrome.tabs.get(tabId);
    const site = siteKey(tab.url);
    if (!site) return;
    await pauseBrain(site);
    await forgetAdSite(site);
    // What the scanner hid here was wrong: the model learns that, then the page comes back whole.
    const features = await reports.takeBrainFeatures(tabId);
    if (!tab.incognito && features.length) await trainBrainAll(features, 0);
    await chrome.tabs.reload(tabId);
  },
  takePicker: async (tabId) => {
    const session = (await chrome.storage.session.get(PICKER_KEY))[PICKER_KEY] as
      { tabId: number; until: number } | undefined;
    if (session?.tabId !== tabId) return false;
    await chrome.storage.session.remove(PICKER_KEY);
    return session.until > Date.now();
  },
  load: loadSettings,
  save: saveSettings,
  apply: (s) =>
    inQueue(async () => {
      await apply(s);
      // Stored page styles were built for the old site profiles (generic hiding on or off).
      await clearCosmeticCache();
    }),
  applyFilters: (s) =>
    inQueue(async () => {
      await applyFilters(s);
      await clearCosmeticCache();
      await apply(s);
    }),
  listsView,
  refreshUserList,
  forgetUserList,
  customRulesReport,
  cosmeticStart,
  cosmeticDom,
  noteUserOpen,
  countPopupOpen,
  popupBlocked: async (tabId, url, host) => {
    await reports.popupBlocked(tabId, url, host);
    await blockCount.blocked(tabId, `window://${host}`, await pageOf(tabId));
  },
  tabReport: async (tabId) => {
    // Without detailed reports nothing tracks navigations, so the tab itself says where it is.
    const current = (await chrome.tabs.get(tabId)).url;
    const { insecurePassword, passwordTarget, supportScam, miner, loginBrand, ...report } =
      await reports.report(tabId, current);
    const url = report.url ?? current ?? null;
    const page = { ...report, url, site: report.site ?? siteKey(url ?? undefined) };
    const bypassed = await wasProceeded(page.url);
    const pausedUntil = page.site ? await brainPausedUntil(page.site) : null;
    return {
      ...page,
      blocked: await blockCount.count(tabId, await pageOf(tabId)),
      brain:
        report.brain || pausedUntil
          ? { count: 0, reasons: {}, ...report.brain, pausedUntil }
          : null,
      risk: assessRisk(page.url, {
        insecurePassword,
        bypassed,
        passwordTarget,
        supportScam,
        miner,
        loginBrand,
      }),
    };
  },
  consent: (msg, ctx) => handleConsent(msg, ctx, recordConsent),
  proceed,
  pageList: async (url) => blockingList(await loadSettings(), url),
  supportScam: async (tabId) => {
    const url = (await chrome.tabs.get(tabId)).url;
    if (url) await reports.supportScam(tabId, url);
  },
  login: async (tabId, url, tabUrl, brand) => {
    const s = await loadSettings();
    const site = siteKey(tabUrl);
    if (!isProtected(s, site) || !moduleOn(s, site, 'security')) return NO_BLOCK;
    // The page's word alone could flag any site; the address must really be another one.
    const claimed = brand && loginBrandMismatch(url, brand) === brand ? brand : null;
    if (claimed && url === tabUrl) await reports.loginBrand(tabId, url, claimed);
    const allowed = await loginAllowed();
    // A form in a frame is judged by its own address and by the page around it.
    const reasons = new Set<string>();
    for (const u of new Set([url, tabUrl])) {
      if (allowed.includes(hostOf(u))) continue;
      const risk = assessRisk(u, {
        insecurePassword: false,
        bypassed: await wasProceeded(u),
        loginBrand: u === url ? claimed : null,
      });
      for (const f of loginBlockers(risk)) reasons.add(f.text);
    }
    return { block: reasons.size > 0, reasons: [...reasons] };
  },
  allowLogin: async (urls) => {
    const hosts = await loginAllowed();
    const add = urls.map(hostOf).filter((h) => h && !hosts.includes(h));
    if (add.length)
      await chrome.storage.session.set({
        [LOGIN_ALLOWED_KEY]: [...hosts, ...new Set(add)].slice(-200),
      });
  },
  miner: async (tabId, stopped) => {
    const url = (await chrome.tabs.get(tabId)).url;
    if (url) await reports.miner(tabId, url, stopped);
  },
  passwordElsewhere: async (tabId, host) => {
    const { url } = await chrome.tabs.get(tabId);
    if (url && passwordTarget(url, `https://${host}/`)) {
      await reports.passwordElsewhere(tabId, host, url);
    }
  },
  insecurePassword: async (tabId) =>
    reports.insecurePassword(tabId, (await chrome.tabs.get(tabId)).url),
  embedsLoaded,
  loadEmbeds,
  sponsorSegments,
  // A count and a time only: which video or page showed the warning is not kept.
  youtubeWarned: async () => {
    const w = await youtubeWarnings();
    await chrome.storage.local.set({ [WARNINGS_KEY]: { count: w.count + 1, last: Date.now() } });
  },
  youtubeWarnings,
  statsView: (days) => stats.view(days),
  clearStats: async () => {
    await stats.reset();
    return stats.view(7);
  },
  exportSettings: async (s) => ({ ...exportSettings(s), stats: await stats.dump() }),
  importSettings,
  pageEvent: async (tabId, url, event, to) => {
    if (event === 'reloaded') await reports.reloaded(tabId, url);
    else if (event === 'changed') await blockCount.reset(tabId);
    else if (event === 'leaving' && to !== undefined) popupGuard.leaving(tabId, url);
    else if (event === 'shown') {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return;
      // Remembered for the site's next pages, which then ask only if there is a mark to show.
      if (!tab.incognito) await rememberMark(url, pageMark(url));
      await setBadge(await loadSettings(), tab);
    }
  },
  restoreStats: async (raw) => {
    const dump = parseStatsDump(raw);
    if (dump) await stats.restore(dump);
  },
});

const popupGuard = installPopupGuard(loadSettings, (url, incognito, opener) => {
  stats.popup(url, incognito);
  if (opener !== undefined)
    void (async () => blockCount.blocked(opener, url, await pageOf(opener)))();
});
void loadSettings().then(syncListeners);
installSecurityGuard(
  loadSettings,
  blockingList,
  (url, list, incognito) => stats.page(url, list, incognito),
  isPagePopup,
  (url, incognito) => stats.popup(url, incognito),
);

const shortcut = createShortcuts({
  load: loadSettings,
  route: (message) => route(message, { kind: 'ui', url: '' }),
  reload: (tabId) => chrome.tabs.reload(tabId),
});
// Neither exists in Firefox for Android.
(chrome.commands as typeof chrome.commands | undefined)?.onCommand.addListener((name, tab) => {
  void shortcut(name, tab).catch(() => undefined);
});
(chrome.contextMenus as typeof chrome.contextMenus | undefined)?.onClicked.addListener(
  (info, tab) => void shortcut(String(info.menuItemId), tab).catch(() => undefined),
);

/** Subscribed lists are re-downloaded daily; built-in lists update with the extension. */
const LIST_REFRESH_ALARM = 'userLists/refresh';
const DAY_MINUTES = 24 * 60;
const BUILTIN_UPDATE_ALARM = 'builtinLists/update';
const BUILTIN_UPDATE_MINUTES = 12 * 60;

// Chromium may drop alarms on browser restart, so both install and startup make sure it exists.
async function ensureListAlarm(): Promise<void> {
  if (!(await chrome.alarms.get(BUILTIN_UPDATE_ALARM))) {
    // Soon after install: a package is already behind the lists on the day it is built.
    await chrome.alarms.create(BUILTIN_UPDATE_ALARM, {
      delayInMinutes: 1,
      periodInMinutes: BUILTIN_UPDATE_MINUTES,
    });
  }
  if (await chrome.alarms.get(LIST_REFRESH_ALARM)) return;
  await chrome.alarms.create(LIST_REFRESH_ALARM, {
    delayInMinutes: DAY_MINUTES,
    periodInMinutes: DAY_MINUTES,
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PAUSE_ALARM) {
    void route({ type: 'site/expirePauses' }, { kind: 'ui', url: '' });
    return;
  }
  if (alarm.name === BUILTIN_UPDATE_ALARM) {
    void loadSettings().then((s) => (s.autoUpdateLists ? updateLists() : undefined));
    return;
  }
  if (alarm.name !== LIST_REFRESH_ALARM) return;
  void loadSettings().then(async (s) => {
    if (s.userLists.length > 0) await route({ type: 'userList/refresh' }, { kind: 'ui', url: '' });
  });
});

const VERSION_KEY = 'appliedVersion';

async function migrateSettings(): Promise<Settings> {
  // Learning used to hang on the optional webRequest permission; who had granted it keeps it.
  const raw = (await chrome.storage.local.get('settings')).settings as
    { privacy?: { learnTrackers?: boolean } } | undefined;
  const learns =
    raw?.privacy && raw.privacy.learnTrackers === undefined && (await learnedFromNetwork());
  const stored = await loadSettings();
  // Known here at once, not only after the popup first opens.
  const s = 'brave' in navigator ? { ...stored, isBrave: true } : stored;
  if (learns) s.privacy.learnTrackers = true;
  await saveSettings(s);
  return s;
}

/**
 * Migrates settings and rewrites everything the browser holds for us: rules and scripts. Resolves
 * once the settings are stored.
 */
function setUpThisVersion(): Promise<Settings> {
  void ensureListAlarm();
  if (chrome.contextMenus as typeof chrome.contextMenus | undefined) void createMenu();
  void chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  // The browser remembers this from older versions; its count climbs on pages without ads.
  void chrome.declarativeNetRequest.setExtensionActionOptions?.({
    displayActionCountAsBadgeText: false,
  });
  const settings = migrateSettings();
  void inQueue(async () => {
    const s = await settings;
    await apply(s);
    await applyFilters(s);
    await clearCosmeticCache();
    await chrome.storage.local.set({ [VERSION_KEY]: chrome.runtime.getManifest().version });
  });
  return settings;
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') void chrome.tabs.create({ url: 'dashboard.html#welcome' });
});

/**
 * False when the browser no longer holds our page scripts: loading the same version again (the
 * reload button on the extensions page) drops them, and the version alone would not tell.
 */
async function isSetUp(): Promise<boolean> {
  const stored = await chrome.storage.local.get(VERSION_KEY);
  if (stored[VERSION_KEY] !== chrome.runtime.getManifest().version) return false;
  if ((await chrome.scripting.getRegisteredContentScripts()).length > 0) return true;
  // With protection off there are none to hold.
  return !(await loadSettings()).enabled;
}

// Every install and update, and also files of an unpacked extension changed between browser runs
// (onInstalled never fires then). Not on onInstalled as well: the worker start already runs this.
const migrated: Promise<unknown> = isSetUp()
  .then((done) => (done ? undefined : setUpThisVersion()))
  .catch(() => undefined);

// Session storage (filter reports) is cleared on browser restart; dynamic rules persist.
chrome.runtime.onStartup.addListener(() => {
  void ensureListAlarm();
  void route({ type: 'site/expirePauses' }, { kind: 'ui', url: '' });
  void inQueue(async () => applyFilters(await loadSettings()));
});

chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  const kind = senderKind(sender, chrome.runtime.id, chrome.runtime.getURL(''));
  const msg = parseMessage(raw);
  if (!kind || !msg) {
    sendResponse({ ok: false, error: 'Invalid message' } satisfies Reply<never>);
    return false;
  }
  route(msg, {
    kind,
    url: sender.url ?? '',
    tabUrl: sender.tab?.url,
    tabId: sender.tab?.id,
    frameId: sender.frameId,
    documentId: sender.documentId,
    incognito: sender.tab?.incognito,
  }).then(
    (data) => sendResponse({ ok: true, data } satisfies Reply<unknown>),
    (e: unknown) =>
      sendResponse({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      } satisfies Reply<never>),
  );
  return true;
});
