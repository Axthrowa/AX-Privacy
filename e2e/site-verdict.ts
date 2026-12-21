/**
 * Pages change from one load to the next: another variant, a slow feed, an empty answer. AX is to
 * blame only for a difference between every load without it and every load with it.
 * `judge` names the problem between two loads, or returns null.
 */
export function lastingProblem<T>(
  without: readonly T[],
  withAx: readonly T[],
  judge: (without: T, withAx: T) => string | null,
): string | null {
  const found = without.flatMap((w) => withAx.map((a) => judge(w, a)));
  return found.length > 0 && found.every((p) => p !== null) ? (found[0] ?? null) : null;
}

const MAX_LINES = 12;
const MAX_LENGTH = 80;

/** The first lines of a page that are not there with AX: what to look for by hand. */
export function missingLines(without: string, withAx: string): string[] {
  const lines = (text: string) => text.split('\n').map((l) => l.trim());
  const kept = new Set(lines(withAx));
  return [...new Set(lines(without))]
    .filter((l) => l && !kept.has(l))
    .slice(0, MAX_LINES)
    .map((l) => l.slice(0, MAX_LENGTH));
}
