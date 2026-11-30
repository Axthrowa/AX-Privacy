/**
 * "You're using an ad blocker, please disable it" walls. Text only: the wall names an ad blocker and
 * asks for it to go (turn off, allow list, support us). Short on purpose: an article about ad
 * blockers is long and is never the box on top of the page.
 */
const BLOCKER =
  /ad[\s-]?block|reklam\s*engel|werbe-?blocker|bloqueador(?:es)?\s+de\s+(?:anuncios|an[uú]ncios|publicidad)|bloqueur|blocc(?:o|ante)\s+(?:degli\s+|di\s+)?annunci|blokad[aąy]\s+reklam/i;
const ASK =
  /disable|turn(?:ing)?\s+(?:it\s+)?off|switch\s+off|deactivate|pause|whitelist|allow\s*-?list|allow\s+ads|support\s+us|kapat|devre\s*d[ıi][şs][ıi]|beyaz\s+liste|izin\s+ver|deaktivier|ausschalten|d[ée]sactiv|desactiv|disattiv|wy[łl][aą]cz|uitschakelen/i;

/** At most this much text: a dialog, not a page. */
export const WALL_MAX_TEXT = 1500;

export function isWallText(text: string): boolean {
  return text.length <= WALL_MAX_TEXT && BLOCKER.test(text) && ASK.test(text);
}
