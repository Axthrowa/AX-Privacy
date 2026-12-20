import type { PopupMode } from '../engines/popup/click.ts';
import { L } from '../shared/i18n.ts';
import { send } from '../shared/messages.ts';
import type { Settings } from '../shared/types.ts';
import { Toggle } from './Toggle.tsx';

const MODES: { value: PopupMode; label: string }[] = [
  { value: 'relaxed', label: L('Gevşek: yalnız kesin reklamlar', 'Relaxed: clear ads only') },
  {
    value: 'balanced',
    label: L('Dengeli: giriş ve ödeme açılır', 'Balanced: sign-in and payment open'),
  },
  {
    value: 'strict',
    label: L('Sıkı: tanınmayan her pencere', 'Strict: every unknown window'),
  },
];

export function Popups({
  settings,
  guard,
}: {
  settings: Settings;
  guard(action: () => Promise<unknown>): Promise<void>;
}) {
  const { shields, popupAllow } = settings;
  return (
    <section id="popups">
      <h2>{L('Açılır pencereler', 'Pop-up windows')}</h2>
      <Toggle
        label={L('Pop-up kalkanı', 'Pop-up shield')}
        checked={shields.popups}
        onChange={(on) => void guard(() => send('shields/set', { shields: { popups: on } }))}
      />
      <label className="toggle">
        <span>{L('Hassasiyet', 'Sensitivity')}</span>
        <select
          aria-label={L('Pop-up kalkanı hassasiyeti', 'Pop-up shield sensitivity')}
          value={shields.popupMode}
          disabled={!shields.popups}
          onChange={(e) =>
            void guard(() =>
              send('shields/set', { shields: { popupMode: e.target.value as PopupMode } }),
            )
          }
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <p className="note">
        {L(
          'Değişiklik sayfalar yenilenince geçerli olur.',
          'Changes take effect when pages are reloaded.',
        )}
      </p>
      <Toggle
        label={L('Pencere engellenince sayfada bildir', 'Say on the page when a window is blocked')}
        checked={shields.popupNotice}
        disabled={!shields.popups}
        onChange={(on) => void guard(() => send('shields/set', { shields: { popupNotice: on } }))}
      />
      <p className="note">
        {L(
          'Bir düğmenin açtığı pencere engellenince sağ altta “Aç” ve “İzin ver” düğmeleri 8 saniye görünür.',
          'When a window a button opens is blocked, “Open” and “Allow” buttons show at the bottom right for 8 seconds.',
        )}
      </p>
      {popupAllow.length > 0 && (
        <>
          <h3>{L('Pencere açabilen siteler', 'Sites that may open windows')}</h3>
          <ul className="sites">
            {popupAllow.map((site, i) => (
              <li key={site}>
                {/* The user asked that site names never show in the dashboard. */}
                <span>{`Site ${i + 1}`}</span>
                <button
                  type="button"
                  onClick={() =>
                    void guard(() => send('popup/setAllowed', { site, allowed: false }))
                  }
                >
                  {L('İzni kaldır', 'Remove permission')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
