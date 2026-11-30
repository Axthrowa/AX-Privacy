import { parse } from 'tldts';

// Apart from brain.ts: the public suffix list is large, and the page scanner gets the page's
// registrable domain from the background instead of carrying the list into every frame.

/** Registrable domain (eTLD+1) of a hostname, the hostname itself when it has none. */
export function rootDomain(hostname: string): string {
  const host = hostname.trim().toLowerCase();
  if (!host) return '';
  return parse(host, { allowPrivateDomains: true }).domain ?? host;
}
