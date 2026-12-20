import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { L } from '../shared/i18n.ts';
import { send } from '../shared/messages.ts';
import type { Settings, Theme } from '../shared/types.ts';
import { ACCENTS, POPUP_CARDS, type Accent, type PopupCard } from '../shared/ui.ts';
import { Toggle } from './Toggle.tsx';

const THEMES: Record<Theme, string> = {
  dark: L('Koyu', 'Dark'),
  light: L('Açık', 'Light'),
  system: L('Sistemle aynı', 'Same as the system'),
};
const ACCENT_NAME: Record<Accent, string> = {
  blue: L('Mavi', 'Blue'),
  green: L('Yeşil', 'Green'),
  purple: L('Mor', 'Purple'),
  orange: L('Turuncu', 'Orange'),
};
const CARD_NAME: Record<PopupCard, string> = {
  stats: L('Sayaç kartları', 'Counter cards'),
  brain: L('AX-Brain kartı', 'AX-Brain card'),
  lists: L('Özel filtre listeleri', 'Custom filter lists'),
  modules: L('Koruma modülleri', 'Protection modules'),
};

export function Appearance({
  settings,
  guard,
}: {
  settings: Settings;
  guard(action: () => Promise<unknown>): Promise<void>;
}) {
  const { ui, theme, badgeCount } = settings;
  const set = (patch: Partial<Settings['ui']>) => void guard(() => send('ui/set', { ui: patch }));
  return (
    <>
      <section id="appearance">
        <h2>{L('Görünüm', 'Appearance')}</h2>
        <label className="toggle">
          <span>{L('Tema', 'Theme')}</span>
          <select
            aria-label={L('Tema', 'Theme')}
            value={theme}
            onChange={(e) => {
              const next = e.target.value as Theme;
              void guard(() => send('theme/set', { theme: next }));
            }}
          >
            {Object.entries(THEMES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="toggle">
          <span>{L('Renk', 'Color')}</span>
          <ToggleGroup.Root
            type="single"
            className="accents"
            role="radiogroup"
            aria-label={L('Renk', 'Color')}
            value={ui.accent}
            onValueChange={(accent) => accent && set({ accent: accent as Accent })}
          >
            {ACCENTS.map((a) => (
              <ToggleGroup.Item key={a} value={a} className="accent" data-accent={a}>
                {ACCENT_NAME[a]}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup.Root>
        </div>
        <Toggle
          label={L('Simgede engellenen sayısını göster', 'Show the blocked count on the icon')}
          checked={badgeCount}
          onChange={(on) => void guard(() => send('badge/set', { count: on }))}
        />
        <p className="note">
          {L(
            'Sayfada engellenen farklı adresleri sayar; aynı adresin tekrarı ve arka plandaki ölçüm istekleri sayıyı artırmaz. Brave Shields’in durdurdukları da girebilir.',
            'Counts the different addresses blocked on the page; repeats of one address and background measurements do not raise it. What Brave Shields stopped may be included.',
          )}
        </p>
      </section>
      <section>
        <h2>{L('Açılır pencere (popup)', 'Toolbar popup')}</h2>
        <Toggle
          label={L('Sade popup', 'Compact popup')}
          checked={ui.compact}
          onChange={(compact) => set({ compact })}
        />
        <p className="note">
          {L(
            'Yalnız site, ana anahtar, kısa duraklatma ve sayaçlar görünür. Güvenlik uyarıları ve engellenen pencereler her zaman görünür.',
            'Shows only the site, its main switch, the short pauses and the counters. Security warnings and blocked windows always show.',
          )}
        </p>
        {POPUP_CARDS.map((card) => (
          <Toggle
            key={card}
            label={CARD_NAME[card]}
            checked={!ui.hiddenCards.includes(card)}
            disabled={ui.compact && card !== 'stats'}
            onChange={(on) =>
              set({
                hiddenCards: on
                  ? ui.hiddenCards.filter((c) => c !== card)
                  : [...ui.hiddenCards, card],
              })
            }
          />
        ))}
      </section>
      <section>
        <h2>{L('Klavye ve sağ tık', 'Keyboard and right-click')}</h2>
        <p className="note">
          {L(
            'Alt+Shift+P bu siteyi duraklatır ya da sürdürür, Alt+Shift+H öğe seçtirir, Alt+Shift+L giriş için 10 dakika duraklatır. Tuşları tarayıcının eklenti kısayolları sayfasından değiştirebilirsiniz. Aynı işlemler sağ tık menüsünde de var.',
            'Alt+Shift+P pauses or resumes this site, Alt+Shift+H picks an element, Alt+Shift+L pauses for 10 minutes to sign in. The keys can be changed on the browser’s extension shortcuts page. The right-click menu has the same actions.',
          )}
        </p>
      </section>
    </>
  );
}
