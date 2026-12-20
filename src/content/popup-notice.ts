// Says that the pop-up guard (popups.ts, page's world) blocked a window, and lets the user open it
// or allow windows on this site. The buttons live here because a page must not press them.
import { parseBlockedPopup, POPUP_BLOCKED_EVENT } from '../engines/popup/notice.ts';
import { L } from '../shared/i18n.ts';
import { send } from '../shared/messages.ts';

const TOAST_MS = 8000;
/** A page full of pop-unders must not become a page full of notices. */
const MAX_TOASTS = 3;
const seen = new Set<string>();
let shown = 0;
let toast: HTMLElement | undefined;

/** Permission covers the site in the address bar, so a frame from another site cannot ask for it. */
function sameSiteTop(): boolean {
  try {
    return window.top?.location.origin === location.origin;
  } catch {
    return false;
  }
}

function showToast(text: string, buttons: [label: string, run: () => void][]): void {
  toast?.remove();
  const el = document.createElement('ax-popup-toast');
  toast = el;
  const root = el.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; }
    div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px;
      max-width: min(420px, calc(100vw - 56px)); background: #111827; color: #f8fafc;
      border: 1px solid #334155; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.4);
      font: 13px/1.4 -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }
    span { flex: 1 1 100%; overflow-wrap: anywhere; }
    button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 6px 10px;
      font: inherit; font-weight: 600; cursor: pointer; }
    button + button { background: #334155; }
    button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }`;
  const box = document.createElement('div');
  box.setAttribute('role', 'status');
  const label = document.createElement('span');
  label.textContent = text;
  box.append(label);
  for (const [name, run] of buttons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      el.remove();
      run();
    });
    box.append(b);
  }
  root.append(style, box);
  document.documentElement.append(el);
  // The time runs only while the notice can be seen: "Open" leaves this tab for the new one.
  const hide = () =>
    setTimeout(() => {
      if (!document.hidden) el.remove();
      else document.addEventListener('visibilitychange', hide, { once: true });
    }, TOAST_MS);
  hide();
}

function showBlocked(url: string | null, host: string): void {
  const buttons: [string, () => void][] = [];
  if (url) {
    buttons.push([
      L('Aç', 'Open'),
      () => {
        // Vouches for the tab, so the background guard leaves it open.
        void send('popup/openBlocked', { url })
          .then(({ allowed }) => {
            if (allowed) showAllowed();
          })
          .catch(() => undefined);
        window.open(url);
      },
    ]);
  }
  if (sameSiteTop() && !chrome.extension.inIncognitoContext) {
    buttons.push([
      L('Bu sitede izin ver ve yenile', 'Allow on this site and reload'),
      () =>
        void send('popup/allowHere', { allowed: true })
          .then(() => window.top?.location.reload())
          .catch(() => undefined),
    ]);
  }
  showToast(
    host
      ? L(`AX Privacy bir pencereyi engelledi: ${host}`, `AX Privacy blocked a window: ${host}`)
      : L('AX Privacy bir pencereyi engelledi.', 'AX Privacy blocked a window.'),
    buttons,
  );
}

/** Opening the same site's blocked windows twice says the block is wrong there. */
function showAllowed(): void {
  showToast(
    L(
      'Engellenen pencereyi iki kez açtınız; AX Privacy bu sitede pencerelere artık izin veriyor. Sayfa yenilenince geçerli olur.',
      'You opened a blocked window twice, so AX Privacy now allows windows on this site. It takes effect when the page reloads.',
    ),
    [
      [
        L('Geri al', 'Undo'),
        () => void send('popup/allowHere', { allowed: false }).catch(() => undefined),
      ],
    ],
  );
}

document.addEventListener(POPUP_BLOCKED_EVENT, (e) => {
  const popup = parseBlockedPopup((e as CustomEvent<unknown>).detail);
  if (!popup) return;
  if (!seen.has(popup.host) && seen.size < 10) {
    seen.add(popup.host);
    void send('popup/blocked', { host: popup.host }).catch(() => undefined);
  }
  if (popup.show && shown < MAX_TOASTS) {
    shown++;
    showBlocked(popup.url, popup.host);
  }
});
