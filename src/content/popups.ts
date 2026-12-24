import {
  POPUP_ARM_MS,
  callersOf,
  isAccountLabel,
  isForeignPopup,
  isLinkHijack,
  isScriptLink,
  isTabUnder,
  isTabUnderRedirect,
  shouldBlockOpen,
  type PopupMode,
} from '../engines/popup/click.ts';
import { decoy } from '../engines/popup/decoy.ts';
import { guardLeavePrompt } from '../engines/popup/leave.ts';
import { POPUP_BLOCKED_EVENT } from '../engines/popup/notice.ts';
import { allowsNotificationPrompt, isAdServiceWorker, rateLimiter } from '../engines/popup/push.ts';

// uBO Lite's prevent-window-open (scriptlets.js) blocks window.open and answers with a decoy
// iframe, because popunder scripts copy open from a fresh iframe's contentWindow. Replacing only
// the page's window.open leaves that copy native. Evidence: ev_34a69f1ecdaaa5a7bc08ef03583cb72f38391c87339d59cbe78685c2aff8e1a7.
const guarded = new WeakSet<Window>();
// Set by a one-line file registered before this one (engines/core/control.ts), gone before the page runs.
const preset = self as { __axPopupMode?: PopupMode };
const mode = preset.__axPopupMode ?? 'balanced';
delete preset.__axPopupMode;
let armedUntil = 0;
let clickedHref: string | null = null;
let clickedNewTab = false;
let overlay = false;
let onControl = false;
let label = '';
/** The next steps of a sign-in (choose an account, confirm a code) open windows of their own. */
const SIGN_IN_MS = 2 * 60_000;
let signInUntil = 0;
/** When this tab last opened a new tab after the user's click; tab-unders redirect it then. */
let openedTabAt = 0;

/** Records that a new tab is opening, when it comes from the user's click. */
function noteNewTab(): void {
  if (Date.now() < armedUntil) openedTabAt = Date.now();
}

/** The one decision every way of opening a tab goes through. */
function isAdWindow(dest: string): boolean {
  if (Date.now() >= armedUntil) return false;
  const styles = document.querySelectorAll<HTMLLinkElement>('link[rel~=stylesheet][href]');
  const click = {
    onControl,
    callers: callersOf(new Error().stack),
    label,
    styleHosts: Array.from(styles, (l) => l.href),
  };
  // Only buttons: an ad script hooks clicks anywhere, and a hijacked link shows what was wanted.
  const signingIn = onControl && !clickedHref && Date.now() < signInUntil;
  const proof = mode === 'balanced' && signingIn ? 'relaxed' : mode;
  if (!shouldBlockOpen(location.href, dest, clickedHref, overlay, click, proof)) return false;
  if (!overlay && (onControl || clickedHref)) noteBlocked(dest);
  return true;
}

/** Tells the notice (popup-notice.ts); a click on empty space asked for nothing, so it stays quiet. */
function noteBlocked(dest: string): void {
  const url = dest && URL.canParse(dest, location.href) ? new URL(dest, location.href).href : '';
  const detail = JSON.stringify({ url, show: onControl && !clickedHref });
  document.dispatchEvent(new CustomEvent(POPUP_BLOCKED_EVENT, { detail }));
}

const opensNewTab = (target: string | null) =>
  !!target &&
  !['_self', '_parent', '_top'].includes(target.toLowerCase()) &&
  !document.getElementsByName(target).length;

/** Ad scripts also open tabs by submitting a hidden form or clicking a link they never attach. */
function guardElements(win: Window & typeof globalThis): void {
  const form = win.HTMLFormElement.prototype;
  for (const method of ['submit', 'requestSubmit'] as const) {
    const native = form[method] as (this: HTMLFormElement, ...args: unknown[]) => void;
    (form as unknown as Record<string, unknown>)[method] = function (
      this: HTMLFormElement,
      ...args: unknown[]
    ) {
      const newTab = opensNewTab(this.getAttribute('target'));
      if (!(newTab && isAdWindow(this.action))) {
        if (newTab) noteNewTab();
        native.apply(this, args);
      }
    };
  }
  const anchor = win.HTMLAnchorElement.prototype;
  const nativeClick = anchor.click;
  anchor.click = function (this: HTMLAnchorElement) {
    const newTab = opensNewTab(this.getAttribute('target'));
    if (!(newTab && isAdWindow(this.href))) {
      if (newTab) noteNewTab();
      nativeClick.call(this);
    }
  };
  const nativeDispatch = anchor.dispatchEvent;
  anchor.dispatchEvent = function (this: HTMLAnchorElement, event: Event) {
    const adClick =
      event.type === 'click' && opensNewTab(this.getAttribute('target')) && isAdWindow(this.href);
    return adClick ? false : nativeDispatch.call(this, event);
  };
}

function covers(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width >= innerWidth * 0.7 && r.height >= innerHeight * 0.7;
}

/** A link with nothing to see in it, lying on a player: the click was meant for the player. */
function hidesPlayer(link: Element, x: number, y: number): boolean {
  return (
    !link.textContent?.trim() &&
    !link.querySelector('img,picture,svg,video,canvas') &&
    getComputedStyle(link).backgroundImage === 'none' &&
    document.elementsFromPoint(x, y).some((el) => el !== link && el.matches('video,iframe,embed'))
  );
}

/** Opens the clicked link here, and stops the ad redirect the script sends this tab to next. */
function keepTab(dest: string): void {
  const until = Date.now() + POPUP_ARM_MS;
  const doc = (u: string) => u.split('#')[0];
  location.assign(dest);
  // Firefox has no Navigation API: a timer then makes the link the last navigation.
  if (!window.navigation) {
    setTimeout(() => location.assign(dest));
    return;
  }
  window.navigation.addEventListener('navigate', (e) => {
    if (Date.now() < until && e.cancelable && doc(e.destination.url) !== doc(dest))
      e.preventDefault();
  });
}

function guard(win: Window): void {
  if (guarded.has(win)) return;
  let native: typeof win.open;
  try {
    native = win.open.bind(win);
  } catch {
    return;
  }
  const hooked = function (url?: string | URL, target?: string, features?: string) {
    const dest = url instanceof URL ? url.href : String(url ?? '');
    // `_self` and the like navigate this window: no new tab, nothing to block.
    const sameWindow = target !== undefined && target !== '' && !opensNewTab(target);
    if (sameWindow) return native(url, target, features);
    if (isAdWindow(dest)) return decoy();
    if (
      window === top &&
      Date.now() < armedUntil &&
      isTabUnder(location.href, dest, clickedHref, clickedNewTab)
    ) {
      keepTab(dest);
      return decoy();
    }
    noteNewTab();
    return native(url, target, features);
  };
  hooked.toString = () => native.toString();
  try {
    Object.defineProperty(win, 'open', { configurable: true, writable: true, value: hooked });
    guardElements(win as Window & typeof globalThis);
    guarded.add(win);
  } catch {
    // The page locked open. The contentWindow hook still covers frames created later.
  }
}

// A fresh frame's window is reachable through either property.
for (const prop of ['contentWindow', 'contentDocument'] as const) {
  const view = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, prop);
  if (!view?.get) continue;
  const get = view.get;
  Object.defineProperty(HTMLIFrameElement.prototype, prop, {
    configurable: true,
    enumerable: view.enumerable,
    get() {
      const value = get.call(this) as Window | Document | null;
      // Not `instanceof Document`: a frame's document comes from that frame's own globals.
      const win = prop === 'contentDocument' ? (value as Document | null)?.defaultView : value;
      if (win) guard(win as Window);
      return value;
    },
  });
}
guard(window);

const CONTROLS =
  'button,input,select,label,summary,[role=button],[role=link],[role=menuitem],[onclick]';

function isControl(target: EventTarget | null): boolean {
  // A click on a page-wide layer, or under a page-wide pointer cursor, says nothing about intent.
  // Inside a frame that is normal: a pay or sign-in button fills its own frame.
  if (!(target instanceof Element) || (window === top && covers(target))) return false;
  if (target.closest(CONTROLS)) return true;
  return (
    getComputedStyle(target).cursor === 'pointer' &&
    getComputedStyle(document.body).cursor !== 'pointer'
  );
}

/** What the clicked control says, by its text or its accessible name. */
function labelOf(target: EventTarget | null): string {
  if (!(target instanceof Element)) return '';
  const el = target.closest(`a[href],${CONTROLS}`) ?? target;
  const name = el.getAttribute('aria-label') ?? el.getAttribute('title');
  return (name || el.textContent || (el instanceof HTMLInputElement ? el.value : '')).trim();
}

const onPlayer = (x: number, y: number) =>
  document.elementsFromPoint(x, y).some((el) => el instanceof HTMLVideoElement);

function arm(e: MouseEvent): void {
  const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
  const modified = e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;
  // The user opens the link in a new tab: the page may try to send this tab away meanwhile.
  if (modified && e.isTrusted && link instanceof HTMLAnchorElement && e.button !== 2) {
    openedTabAt = Date.now();
    clickedHref = link.href;
  }
  if (modified) return;
  if (!e.isTrusted) {
    // Pages replay the user's click with their own events; those must not erase what was clicked.
    const armed = Date.now() < armedUntil;
    if (!armed) {
      armedUntil = Date.now() + POPUP_ARM_MS;
      clickedHref = null;
      overlay = false;
      onControl = false;
      label = '';
    }
    if (
      link instanceof HTMLAnchorElement &&
      isForeignPopup(location.href, link.href) &&
      (!armed || isAdWindow(link.href))
    ) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }
  armedUntil = Date.now() + POPUP_ARM_MS;
  const href = link instanceof HTMLAnchorElement ? link.href : null;
  const scriptLink = href !== null && isScriptLink(location.href, href);
  clickedHref = scriptLink ? null : href;
  clickedNewTab = link instanceof HTMLAnchorElement && opensNewTab(link.getAttribute('target'));
  // A player's own buttons sit on the video: clicks there never ask for a new window.
  onControl = scriptLink || (isControl(e.target) && !onPlayer(e.clientX, e.clientY));
  label = onControl || href !== null ? labelOf(e.target) : '';
  if (isAccountLabel(label)) signInUntil = Date.now() + SIGN_IN_MS;
  if (clickedNewTab && e.type === 'click') openedTabAt = Date.now();
  overlay =
    link instanceof HTMLAnchorElement &&
    isForeignPopup(location.href, link.href) &&
    (covers(link) || hidesPlayer(link, e.clientX, e.clientY));
  if (!overlay || !(link instanceof HTMLAnchorElement)) return;
  e.preventDefault();
  e.stopPropagation();
  link.style.setProperty('pointer-events', 'none', 'important');
  const under = document.elementFromPoint(e.clientX, e.clientY);
  if (under && under !== link) under.dispatchEvent(new MouseEvent(e.type, e));
}

for (const type of ['pointerdown', 'mousedown', 'click', 'auxclick'] as const) {
  addEventListener(type, arm, true);
}

// Typing, not focus: a page can focus a hidden password field by itself.
addEventListener(
  'input',
  (e) => {
    if (e.isTrusted && e.target instanceof HTMLInputElement && e.target.type === 'password')
      signInUntil = Date.now() + SIGN_IN_MS;
  },
  true,
);

/**
 * Tab-under: the clicked link opens in a new tab and the page sends this tab to an ad by script,
 * meta refresh or form, while the user looks at the new tab. A link hijack: the user clicks a link
 * to another page of the site and a script sends this tab to an ad site instead. Chromium files a script redirect made
 * during the click as a link click, so the background redirect guard cannot see it; the Navigation
 * API can. shortcut: Firefox before the Navigation API keeps only the background guard.
 */
if (window === top && window.navigation) {
  window.navigation.addEventListener('navigate', (e) => {
    if (!e.cancelable || e.userInitiated || e.hashChange || e.downloadRequest !== null) return;
    // Trusted sites ask for clear ads only; while the user signs in, the site moves the tab on
    // to its sign-in host once the account window closes.
    if (mode === 'relaxed' || Date.now() < signInUntil) return;
    const dest = e.destination.url;
    const since = Date.now() - openedTabAt;
    // Pop-unders also wait until the tab is out of sight; a minute covers that without lingering.
    const tabUnder =
      (since <= POPUP_ARM_MS || (document.hidden && since < 60_000)) &&
      isTabUnderRedirect(location.href, dest, clickedHref);
    // The clicked on-site link is swapped for an ad site in this very tab: go where the user meant.
    const hijack =
      Date.now() < armedUntil && !clickedNewTab && isLinkHijack(location.href, dest, clickedHref);
    if (!tabUnder && !hijack) return;
    e.preventDefault();
    if (hijack && clickedHref) location.assign(clickedHref);
  });
}

// Push-ad traps ask for notification permission on load ("click Allow to continue").
if (typeof Notification === 'function') {
  const native = Notification.requestPermission.bind(Notification);
  const hooked = (callback?: NotificationPermissionCallback) => {
    // Browsers without userActivation keep the native behavior.
    if (allowsNotificationPrompt(location.hostname, navigator.userActivation?.isActive ?? true)) {
      return native(callback);
    }
    callback?.('denied');
    return Promise.resolve<NotificationPermission>('denied');
  };
  hooked.toString = () => native.toString();
  Notification.requestPermission = hooked;
}

const sw = navigator.serviceWorker as ServiceWorkerContainer | undefined;
if (sw) {
  const native = sw.register.bind(sw);
  sw.register = (url: string | URL, options?: RegistrationOptions) =>
    isAdServiceWorker(String(url))
      ? Promise.reject(new DOMException('Blocked by AX Privacy', 'SecurityError'))
      : native(url, options);
}

// "Leave site?" only after the user changed something here; pop-under scripts ask it otherwise.
{
  let edited = false;
  const mark = (e: Event) => {
    if (e.isTrusted) edited = true;
  };
  addEventListener('input', mark, true);
  addEventListener('change', mark, true);
  guardLeavePrompt(window, () => edited);
}

// Browser lockers flood history so Back never leaves the page.
{
  const native = history.pushState;
  const allowed = rateLimiter();
  history.pushState = function (this: History, ...args: Parameters<History['pushState']>) {
    if (allowed()) native.apply(this, args);
  };
}
