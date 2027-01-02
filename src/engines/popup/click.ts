import { hostMatches } from '../../shared/site.ts';
import { PROTECTED_HOSTS } from '../core/protected-hosts.ts';
import { isPopunderUrl } from './signatures.ts';

/** As long as a click lets a page open a window (Chromium's transient activation): ads wait it out. */
export const POPUP_ARM_MS = 5000;

function resolved(base: string, url: string): string | null {
  try {
    return new URL(url, base).href;
  } catch {
    return null;
  }
}

/** Second labels that country suffixes register names under: `co.uk`, `com.tr`, `gov.tr`. */
const SECOND_LEVEL = new Set(
  'ac av bel biz co com dr edu gen go gob gov info k12 ltd mil ne net nic nom or org plc pol sch tsk'.split(
    ' ',
  ),
);

/**
 * shortcut: last two labels, three under a known second level of a two-letter country suffix such as
 * `co.uk`. This file runs in every frame, so the 270 KB public suffix list stays out; an unknown
 * second level splits one site in two (same-site windows blocked). Upgrade if a site hits that.
 */
function baseDomain(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (/^[\d.]+$|:/.test(u.hostname)) return u.hostname;
  const labels = u.hostname.split('.');
  const tail = labels.at(-1) ?? '';
  const second = labels.at(-2) ?? '';
  const take = tail.length === 2 && SECOND_LEVEL.has(second) && labels.length > 2 ? 3 : 2;
  return labels.slice(-take).join('.');
}

/** about:blank and a different site. Same-site players and logins stay allowed. */
export function isForeignPopup(pageUrl: string, destUrl: string): boolean {
  // window.open() with no URL is a blank window the script fills in afterwards.
  if (destUrl === '') return true;
  const href = resolved(pageUrl, destUrl);
  if (!href) return false;
  const dest = new URL(href);
  if (dest.protocol === 'about:') return true;
  const page = baseDomain(pageUrl);
  const site = baseDomain(href);
  return page !== null && site !== null && page !== site;
}

/** Where people are legitimately sent in a new window: sign-in, payment, sharing. */
const TRUSTED_DESTINATIONS = new Set([
  'google.com',
  'facebook.com',
  'apple.com',
  'microsoft.com',
  'microsoftonline.com',
  'live.com',
  'github.com',
  'twitter.com',
  'x.com',
  'linkedin.com',
  'reddit.com',
  'pinterest.com',
  'whatsapp.com',
  'telegram.me',
  't.me',
  'discord.com',
  'twitch.tv',
  'paypal.com',
  'stripe.com',
  'amazon.com',
  'yahoo.com',
  'okta.com',
  'auth0.com',
  'steampowered.com',
  'steamcommunity.com',
  'epicgames.com',
  'spotify.com',
  'yandex.com',
  'yandex.com.tr',
  'vk.com',
  'line.me',
  'onelogin.com',
  'amazoncognito.com',
  'b2clogin.com',
]);

export function isTrustedDestination(url: string): boolean {
  const site = baseDomain(url);
  if (site === null) return false;
  if (TRUSTED_DESTINATIONS.has(site)) return true;
  const host = new URL(url).hostname;
  return PROTECTED_HOSTS.some((h) => hostMatches(host, h));
}

/** Where sign-in SDKs are served from, next to the sign-in sites themselves. */
const SIGN_IN_SDK_SITES = new Set(['gstatic.com', 'facebook.net', 'msauth.net', 'msftauth.net']);

const SIGN_IN_PATH = /\/(?:oauth2?|authorize|saml2?|sso|openid|openid-connect|__\/auth)(?:[/.]|$)/i;
/** Also what an ad landing may be called, so only a click on a control makes it count. */
const ENTRY_PATH = /\/(?:log-?in|sign-?in|logon|giris|checkout|3ds\w*|threeds\w*|acs)(?:[/.]|$)/i;

/** An address only a sign-in flow uses: OAuth, OpenID, SAML. */
export function isSignInUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const q = u.searchParams;
  return (
    SIGN_IN_PATH.test(u.pathname) ||
    q.has('SAMLRequest') ||
    (q.has('client_id') && (q.has('redirect_uri') || q.has('response_type')))
  );
}

/** Longer than this is text that mentions signing in, not a button. */
const MAX_LABEL = 60;
const SIGN_IN_LABEL =
  /(?<!\p{L})(?:giriş|oturum aç|üye ol|kayit ol|(?:ile|hesab\p{L}*) (?:devam|bağlan)|öde|ödeme|satin al|paylaş|log ?in|sign ?(?:in|up|on)|continue with|connect with|register|pay|checkout|share)(?!\p{L})/u;

/** Signing in and nothing else: ads say "register" and "continue" as well. */
const ACCOUNT_LABEL =
  /^giriş$|(?<!\p{L})(?:giriş yap\p{L}*|oturum aç\p{L}*|log ?in|sign ?in|(?:continue|connect) with (?:google|apple|facebook|microsoft|x|github|linkedin|e-?mail|phone)|(?:google|apple|facebook|microsoft|x|github|linkedin|e-?posta|telefon)(?: hesabi)? ile)(?!\p{L})/u;

/** Signing out: only a site the user has an account on offers it. */
const SIGN_OUT_LABEL =
  /(?<!\p{L})(?:çikiş yap|güvenli çikiş|oturumu kapat|log ?out|sign ?out)(?!\p{L})/u;

/** Lower-casing leaves Turkish İ as "i" plus a dot above, and I/ı differ by language. */
function plainLabel(label: string): string | null {
  const text = label
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= MAX_LABEL ? text : null;
}

/** A button that asks for a window of its own: sign in, pay, share. */
export function isSignInLabel(label: string): boolean {
  return SIGN_IN_LABEL.test(plainLabel(label) ?? '');
}

/** A button that only signs in. */
export function isAccountLabel(label: string): boolean {
  return ACCOUNT_LABEL.test(plainLabel(label) ?? '');
}

/** A button that signs out. */
export function isSignOutLabel(label: string): boolean {
  return SIGN_OUT_LABEL.test(plainLabel(label) ?? '');
}

/** How much proof a block needs; `strict` is the behavior before 5.9. */
export type PopupMode = 'relaxed' | 'balanced' | 'strict';

/** Script URLs on a call stack, nearest first. Stack formats differ, URLs in them do not. */
export function callersOf(stack: string | undefined): string[] {
  return [...new Set(stack?.match(/https?:\/\/[^\s)'"]+?(?=:\d+:\d+|[\s)'"]|$)/g) ?? [])];
}

export interface ClickContext {
  /** The click landed on something meant to be clicked: a button, or a pointer-cursor element. */
  onControl: boolean;
  /** Scripts on the stack of the call opening the window. */
  callers: readonly string[];
  /** Text of what was clicked. */
  label?: string;
  /** Stylesheets of the page: whoever serves those also serves the page's own code. */
  styleHosts?: readonly string[];
}

/** A link whose only job is to run a script: `#`, `javascript:`. It says nothing about the target. */
export function isScriptLink(pageUrl: string, href: string): boolean {
  if (href.startsWith('javascript:')) return true;
  const a = resolved(pageUrl, href);
  const b = resolved(pageUrl, pageUrl);
  return a !== null && b !== null && a.split('#')[0] === b.split('#')[0];
}

/** A script from another site, with no part of the page's own code in the call. */
function foreignCaller(
  pageUrl: string,
  destUrl: string,
  callers: readonly string[],
  own: ReadonlySet<string | null>,
): boolean {
  if (callers.length === 0) return false;
  const page = baseDomain(pageUrl);
  const name = page?.split('.')[0] ?? '';
  const dest = baseDomain(destUrl);
  return callers.every((c) => {
    const site = baseDomain(c);
    // A site's own asset host usually carries its name: reddit.com, redditstatic.com.
    if (site === page || (name.length >= 4 && site?.includes(name))) return false;
    return site !== dest && !own.has(site);
  });
}

/**
 * The window is the clicked link after the page's own link handling: mail and social sites wrap links
 * in their redirect or add parameters. Hijacks send you to another site without carrying the link.
 */
function sameDestination(want: string, got: string): boolean {
  if (want === got || baseDomain(want) === baseDomain(got)) return true;
  const carries = (outer: string, inner: string) =>
    outer.includes(inner) || outer.includes(encodeURIComponent(inner));
  return carries(got, want) || carries(want, got);
}

/**
 * A click-time new window is an ad when it leaves the site and is not the link under the cursor.
 * A full-page third-party overlay is an ad even when the opened URL matches that overlay.
 * Without a link to compare, sign-in and share buttons must keep working, while ad scripts that hook
 * every click must not: the difference is what was clicked and whose code asked for the window.
 * Signs of a sign-in or payment window (address, button text, SDK) lift the block.
 */
export function shouldBlockOpen(
  pageUrl: string,
  destUrl: string,
  clickedHref: string | null,
  overlay: boolean,
  click: ClickContext = { onControl: false, callers: [] },
  mode: PopupMode = 'balanced',
): boolean {
  const got = resolved(pageUrl, destUrl || 'about:blank');
  if (got && isPopunderUrl(got)) return true;
  // Pop-unders open this very page in a new window, then send one of the two to the ad.
  const self = (u: string | null) => u?.split('#')[0] === resolved(pageUrl, pageUrl)?.split('#')[0];
  if (self(got)) return !(clickedHref && self(resolved(pageUrl, clickedHref)));
  // A window on an image or script is a placeholder the pop-under sends to the ad afterwards.
  if (
    got &&
    !clickedHref &&
    /\.(?:png|jpe?g|gif|webp|svg|ico|css|js)$/i.test(new URL(got).pathname)
  ) {
    return true;
  }
  if (!isForeignPopup(pageUrl, destUrl)) return false;
  if (overlay) return true;
  if (mode === 'relaxed') return false;
  if (mode === 'balanced') {
    if (isSignInLabel(click.label ?? '')) return false;
    if (got && (click.onControl || clickedHref) && isSignInUrl(got)) return false;
    if (got && click.onControl && ENTRY_PATH.test(new URL(got).pathname)) return false;
  }
  if (clickedHref) {
    const want = resolved(pageUrl, clickedHref);
    return want === null || got === null || !sameDestination(want, got);
  }
  if (got && isTrustedDestination(got)) return false;
  if (!click.onControl) return true;
  const own = new Set<string | null>(
    mode === 'strict' ? [] : [...SIGN_IN_SDK_SITES, ...(click.styleHosts ?? []).map(baseDomain)],
  );
  return foreignCaller(pageUrl, got ?? destUrl, click.callers, own);
}

/**
 * Tab-under: the user clicked a link meant for this tab, and a script opens that link in a new tab
 * instead, so it can send this tab to an ad. The link belongs in this tab.
 */
export function isTabUnder(
  pageUrl: string,
  destUrl: string,
  clickedHref: string | null,
  clickedNewTab: boolean,
): boolean {
  // A script opening an outside link in a new tab is common and harmless; tab-unders stay on site.
  if (!clickedHref || clickedNewTab || isForeignPopup(pageUrl, destUrl)) return false;
  const doc = (u: string) => resolved(pageUrl, u)?.split('#')[0];
  const want = doc(clickedHref);
  return want !== undefined && want === doc(destUrl) && want !== doc(pageUrl);
}

/**
 * The second half of a tab-under: a link just opened in a new tab, and the page now sends the tab
 * left behind to another site by script, meta refresh or form. Only the clicked link may go there.
 */
export function isTabUnderRedirect(
  pageUrl: string,
  destUrl: string,
  clickedHref: string | null,
): boolean {
  if (!isForeignPopup(pageUrl, destUrl)) return false;
  // A site sends the tab on to its sign-in or payment host after a login window: not an ad.
  const dest = resolved(pageUrl, destUrl) ?? '';
  if (isTrustedDestination(dest) || isSignInUrl(dest)) return false;
  const doc = (u: string) => resolved(pageUrl, u)?.split('#')[0];
  return clickedHref === null || doc(clickedHref) !== doc(destUrl);
}

/**
 * A link hijack: the user clicked a link to another page of this site, and a script sends the tab to
 * another site instead. Sign-in and payment hosts stay allowed: some sites start those from a link.
 */
export function isLinkHijack(
  pageUrl: string,
  destUrl: string,
  clickedHref: string | null,
): boolean {
  if (!clickedHref || isForeignPopup(pageUrl, clickedHref)) return false;
  return isTabUnderRedirect(pageUrl, destUrl, clickedHref);
}
