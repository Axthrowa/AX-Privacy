/** Button and link colour; the values are in dashboard/styles.css. */
export const ACCENTS = ['blue', 'green', 'purple', 'orange'] as const;
export type Accent = (typeof ACCENTS)[number];

/** Popup cards that can be hidden. Security warnings and blocked windows always show. */
export const POPUP_CARDS = ['stats', 'brain', 'lists', 'modules'] as const;
export type PopupCard = (typeof POPUP_CARDS)[number];

export interface UiSettings {
  accent: Accent;
  /** The popup shows only the site, its main switch and the counters. */
  compact: boolean;
  hiddenCards: PopupCard[];
}

export const DEFAULT_UI: Readonly<UiSettings> = { accent: 'blue', compact: false, hiddenCards: [] };

const isAccent = (v: unknown): v is Accent => (ACCENTS as readonly unknown[]).includes(v);
const isCard = (v: unknown): v is PopupCard => (POPUP_CARDS as readonly unknown[]).includes(v);

/** Stored or imported settings: what is not valid falls back to the default. */
export function normalizeUi(raw: unknown): UiSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    accent: isAccent(r.accent) ? r.accent : DEFAULT_UI.accent,
    compact: typeof r.compact === 'boolean' ? r.compact : DEFAULT_UI.compact,
    hiddenCards: POPUP_CARDS.filter(
      (c) => Array.isArray(r.hiddenCards) && r.hiddenCards.includes(c),
    ),
  };
}

/** A change sent by a page: anything unknown refuses the whole change. */
export function parseUi(raw: unknown): Partial<UiSettings> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const out: Partial<UiSettings> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'accent' && isAccent(v)) out.accent = v;
    else if (k === 'compact' && typeof v === 'boolean') out.compact = v;
    else if (k === 'hiddenCards' && Array.isArray(v) && v.every(isCard)) out.hiddenCards = v;
    else return null;
  }
  return out;
}

/** How long a temporary pause may last; the first is meant for signing in. */
export const PAUSE_MINUTES = [10, 30, 60] as const;
export type PauseMinutes = (typeof PAUSE_MINUTES)[number];
