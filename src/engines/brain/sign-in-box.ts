import {
  isAccountLabel,
  isSignInUrl,
  isSignOutLabel,
  isTrustedDestination,
} from '../popup/click.ts';
import { AD_LINK_PARAMS, AD_LINK_PATHS, otherSite } from './brain.ts';

// Sign-in boxes look like ads to the scorer: fixed, on top, with a close button and the words
// "continue" or "verify". What tells them apart is what they ask for.

/** Phone number, one-time code and account fields, and sign-in providers' own frames. */
const ACCOUNT_PARTS = [
  'input[type="password"]',
  'input[type="email"]',
  'input[type="tel"]',
  'input[autocomplete~="username"]',
  'input[autocomplete~="one-time-code"]',
  'iframe[src*="accounts.google.com/gsi"]',
  'iframe[src*="appleid.apple.com/auth"]',
  'iframe[src*="facebook.com/plugins/login"]',
].join(',');

const labelOf = (el: Element) => el.getAttribute('aria-label') ?? el.textContent ?? '';

/** Leads to neither this site nor a sign-in: betting ads say "sign in" too. */
function leadsAway(href: string, root: string): boolean {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return false;
  }
  if (!u.protocol.startsWith('http')) return false;
  if (isTrustedDestination(href) || isSignInUrl(href)) return false;
  return otherSite(u.hostname, root) || AD_LINK_PARAMS.test(href) || AD_LINK_PATHS.test(href);
}

function asksToSignIn(el: Element, root: string): boolean {
  if (el.querySelector(ACCOUNT_PARTS)) return true;
  const links = [...el.querySelectorAll<HTMLAnchorElement>('a[href]')];
  if (el.tagName === 'A') links.push(el as HTMLAnchorElement);
  const buttons = [...el.querySelectorAll('button, [role="button"], [role="menuitem"]')];
  const staying = links.filter((a) => !leadsAway(a.href, root));
  // An account menu may also link to the site's help pages or apps elsewhere.
  if ([...buttons, ...staying].some((c) => isSignOutLabel(labelOf(c)))) return true;
  if (staying.length < links.length) return false;
  return [...buttons, ...links].some((c) => isAccountLabel(labelOf(c)));
}

/** A box, button or dialog part that is about signing in or out, such as an account menu. `root`: the page's registrable domain. */
export function isSignInBox(el: Element, root: string): boolean {
  if (asksToSignIn(el, root)) return true;
  const dialog = el.closest('dialog, [role="dialog"], [aria-modal="true"]');
  return dialog !== null && dialog !== el && asksToSignIn(dialog, root);
}
