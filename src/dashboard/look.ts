import type { Settings } from '../shared/types.ts';

const dark = matchMedia('(prefers-color-scheme: dark)');

export const resolveTheme = (theme: Settings['theme']): 'dark' | 'light' =>
  theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme;

/** Puts the chosen theme and colour on the page; "system" keeps following the system. */
export function applyLook(s: Pick<Settings, 'theme' | 'ui'>): void {
  const root = document.documentElement.dataset;
  const set = () => (root.theme = resolveTheme(s.theme));
  set();
  root.accent = s.ui.accent;
  dark.onchange = s.theme === 'system' ? set : null;
}
