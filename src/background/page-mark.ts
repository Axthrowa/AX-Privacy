import { officialGov } from '../engines/security/official.ts';
import { analyzeUrl } from '../engines/security/heuristics.ts';
import type { PageMark } from '../shared/page-mark.ts';

/**
 * The icon's mark for an address, settings aside: a red "!" for a fake-looking one, a green check
 * for a government site over https (over http the page may not be the real one).
 */
export function pageMark(url: string): PageMark {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  if (analyzeUrl(url).some((f) => f.severity !== 'low')) return 'warn';
  return u.protocol === 'https:' && officialGov(u.hostname) ? 'gov' : '';
}
