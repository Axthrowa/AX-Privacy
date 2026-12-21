import { moduleOn } from '../engines/core/control.ts';
import type { Settings } from '../shared/types.ts';
import { siteKey } from '../shared/url.ts';
import { isPageRedirect, isPopunderUrl, type CommitDetails } from '../engines/popup/signatures.ts';
import { popupMatcher } from './filters.ts';

/** How long a new tab counts as a popup of its opener; covers ad-server redirect chains. */
const WINDOW_MS = 5_000;
/** How long a reported middle/ctrl/context-menu click vouches for a new tab with that URL. */
const USER_OPEN_MS = 3_000;
/** The content script's report can arrive just after the tab is created. */
const USER_OPEN_GRACE_MS = 300;

/** `opener`: the tab that opened the window, when one was closed. */
type OnPopup = (url: string, incognito: boolean, opener?: number) => void;

interface Pending {
  opener: number;
  openerUrl: string;
  until: number;
  /** Resolves to true if the user explicitly opened this tab from a link. */
  byUser: Promise<boolean>;
}

const pending = new Map<number, Pending>();
const userOpens = new Map<number, { url: string; until: number }[]>();

export function noteUserOpen(tabId: number, url: string): void {
  const now = Date.now();
  const list = (userOpens.get(tabId) ?? []).filter((o) => o.until > now);
  list.push({ url, until: now + USER_OPEN_MS });
  userOpens.set(tabId, list.slice(-10));
  // Entries expire within seconds, so closed tabs need no listener, which would wake the worker.
  for (const [id, opens] of userOpens) {
    if (opens.every((o) => o.until <= now)) userOpens.delete(id);
  }
}

const OPENS_KEY = 'popupOpens';

/** Kept in memory only (session storage): the sites are gone when the browser closes. */
export async function countPopupOpen(site: string): Promise<number> {
  const stored = await chrome.storage.session.get(OPENS_KEY);
  const opens = (stored[OPENS_KEY] ?? {}) as Record<string, number>;
  const count = (opens[site] ?? 0) + 1;
  await chrome.storage.session.set({ [OPENS_KEY]: { ...opens, [site]: count } });
  return count;
}

function openedByUser(sourceTabId: number, url: string): boolean {
  const now = Date.now();
  return !!userOpens.get(sourceTabId)?.some((o) => o.url === url && o.until > now);
}

/** A tab a page opened by itself moments ago, not one the user opened from a link. */
export async function isPagePopup(tabId: number): Promise<boolean> {
  const p = pending.get(tabId);
  return !!p && Date.now() <= p.until && !(await p.byUser);
}

/** Asked before a tab is closed; a tab that is already gone counts as an ordinary one. */
export const isPrivateTab = (tabId: number): Promise<boolean> =>
  chrome.tabs.get(tabId).then(
    (t) => t.incognito,
    () => false,
  );

async function check(
  load: () => Promise<Settings>,
  tabId: number,
  url: string,
  onPopup?: OnPopup,
): Promise<void> {
  const p = pending.get(tabId);
  if (!p) return;
  if (Date.now() > p.until) {
    pending.delete(tabId);
    return;
  }
  if (!/^https?:/.test(url)) return;
  const s = await load();
  if (!s.shields.popups || !moduleOn(s, siteKey(p.openerUrl), 'network')) return;
  if (!(await popupMatcher(s))(url, p.openerUrl) && !isPopunderUrl(url)) return;
  if (await p.byUser) return;
  pending.delete(tabId);
  const incognito = await isPrivateTab(tabId);
  await chrome.tabs.remove(tabId).catch(() => undefined);
  onPopup?.(url, incognito, p.opener);
}

/**
 * Closes new tabs whose URL matches a `$popup` filter, judged against the opener frame's URL.
 * Tabs the user opened on purpose (middle/ctrl-click, "open in new tab") are never closed.
 */
export function installPopupGuard(
  load: () => Promise<Settings>,
  onPopup?: OnPopup,
): { leaving(tabId: number, from: string): void } {
  const onNav = (d: { tabId: number; frameId: number; url: string }) => {
    if (d.frameId === 0) void check(load, d.tabId, d.url, onPopup);
  };
  // A page-opened tab whose address the rules blocked would stay open on an error page: close it.
  const onError = (d: { tabId: number; frameId: number; url: string; error: string }) => {
    if (d.frameId !== 0 || !d.error.includes('BLOCKED_BY_CLIENT')) return;
    void (async () => {
      if (!(await isPagePopup(d.tabId))) return;
      const opener = pending.get(d.tabId)?.opener;
      pending.delete(d.tabId);
      const incognito = await isPrivateTab(d.tabId);
      await chrome.tabs.remove(d.tabId).catch(() => undefined);
      onPopup?.(d.url, incognito, opener);
    })();
  };
  const onRedirect = redirectGuard(load, onPopup);
  // Navigation events fire for every page; they are watched only while a new tab is in question
  // or a script takes the page to another site.
  let watching: ReturnType<typeof setTimeout> | null = null;
  const watch = () => {
    if (watching) clearTimeout(watching);
    else {
      chrome.webNavigation.onBeforeNavigate.addListener(onNav);
      chrome.webNavigation.onCommitted.addListener(onNav);
      chrome.webNavigation.onCommitted.addListener(onRedirect, WEB);
      chrome.webNavigation.onErrorOccurred.addListener(onError);
    }
    watching = setTimeout(() => {
      watching = null;
      pending.clear();
      lastPage.clear();
      scripted.clear();
      chrome.webNavigation.onBeforeNavigate.removeListener(onNav);
      chrome.webNavigation.onCommitted.removeListener(onNav);
      chrome.webNavigation.onCommitted.removeListener(onRedirect);
      chrome.webNavigation.onErrorOccurred.removeListener(onError);
    }, WINDOW_MS);
  };
  chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => {
    watch();
    // The tab left behind may be sent to an ad next; the page it shows now is where it goes back.
    void chrome.webNavigation
      .getFrame({ tabId: d.sourceTabId, frameId: 0 })
      .then((top) => {
        if (top?.url && !lastPage.has(d.sourceTabId)) lastPage.set(d.sourceTabId, top.url);
      })
      .catch(() => undefined);
    void (async () => {
      const byUser = new Promise<boolean>((done) =>
        setTimeout(() => done(openedByUser(d.sourceTabId, d.url)), USER_OPEN_GRACE_MS),
      );
      const frame = await chrome.webNavigation
        .getFrame({ tabId: d.sourceTabId, frameId: d.sourceFrameId })
        .catch(() => null);
      if (!frame?.url) return;
      pending.set(d.tabId, {
        opener: d.sourceTabId,
        openerUrl: frame.url,
        until: Date.now() + WINDOW_MS,
        byUser,
      });
      await check(load, d.tabId, d.url, onPopup);
    })();
  });
  return {
    /** The page-events script says a script is taking the tab's page `from` to another site. */
    leaving(tabId, from) {
      lastPage.set(tabId, from);
      scripted.add(tabId);
      watch();
      // A fast ad may have opened before this message arrived; no event will tell of it anymore.
      void chrome.webNavigation
        .getFrame({ tabId, frameId: 0 })
        .then((top) => {
          if (!top || !scripted.has(tabId) || !/^https?:/.test(top.url)) return;
          if (siteKey(top.url) !== siteKey(from)) onRedirect({ tabId, frameId: 0, url: top.url });
        })
        .catch(() => undefined);
    },
  };
}

const WEB = { url: [{ schemes: ['http', 'https'] }] };

/**
 * Last committed top-level URL per tab, while navigations are watched; a tab without one lets its
 * next navigation pass.
 */
const lastPage = new Map<number, string>();
/** Tabs whose page said a script is taking it to another site. */
const scripted = new Set<number>();

/**
 * Pop-under scripts also turn the current tab into the ad with a script redirect. When a page
 * redirects its own tab cross-site to a `$popup` match or a pop-under URL, the tab goes back.
 */
function redirectGuard(load: () => Promise<Settings>, onPopup?: OnPopup) {
  return (d: { tabId: number; frameId: number; url: string } & CommitDetails) => {
    if (d.frameId !== 0) return;
    const prev = lastPage.get(d.tabId);
    lastPage.set(d.tabId, d.url);
    const byScript = scripted.delete(d.tabId);
    if (!prev || !isPageRedirect(d, byScript) || siteKey(prev) === siteKey(d.url)) return;
    void (async () => {
      const s = await load();
      if (!s.shields.popups || !moduleOn(s, siteKey(prev), 'network')) return;
      if (!(await popupMatcher(s))(d.url, prev) && !isPopunderUrl(d.url)) return;
      lastPage.set(d.tabId, prev);
      await chrome.tabs.update(d.tabId, { url: prev }).catch(() => undefined);
      onPopup?.(d.url, await isPrivateTab(d.tabId));
    })();
  };
}
