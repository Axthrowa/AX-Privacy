// Page checks of the security module, kept apart from cosmetic filtering so that turning the
// cosmetic shield or a site's ad blocking off never turns them off too.
import {
  isSupportScam,
  loginBrandMismatch,
  SENSITIVE_FIELDS,
} from '../engines/security/page-checks.ts';
import { send } from '../shared/send.ts';
import { blockLogin } from './login-guard.ts';

// Isolated-world half of miner-guard.ts: passes each verdict to the background once per frame.
// One per kind, so forged 'warn' events cannot use up the report of a real 'stop'; on window in
// the capture phase, so a page listener cannot stop the event first.
const sent = new Set<string>();
addEventListener(
  'ax-miner',
  (e) => {
    if (!(e instanceof CustomEvent)) return;
    const verdict = e.detail as unknown;
    if ((verdict !== 'stop' && verdict !== 'warn') || sent.has(verdict)) return;
    sent.add(verdict);
    void send('security/miner', { stopped: verdict === 'stop' }).catch(() => undefined);
  },
  true,
);

// Password typed over plain http: checked at load and when a later-added field gets focus.
if (location.protocol === 'http:' && window === window.top) {
  let reported = false;
  const check = (el: unknown) => {
    if (reported || !(el instanceof HTMLInputElement) || el.type !== 'password') return;
    reported = true;
    void send('security/insecurePassword', {}).catch(() => undefined);
  };
  addEventListener('load', () => check(document.querySelector('input[type="password"]')), {
    once: true,
  });
  addEventListener('focusin', (e) => check(e.target), true);
}

// Fake "your PC is infected, call this number" pages: checked once the text has rendered. The
// forced fullscreen that makes them look like the desktop is undone; the popup explains why.
if (window === window.top) {
  addEventListener(
    'load',
    () =>
      setTimeout(() => {
        const text = document.body?.innerText.slice(0, 20_000) ?? '';
        if (!isSupportScam(text)) return;
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        void send('security/supportScam', {}).catch(() => undefined);
      }, 1500),
    { once: true },
  );
}

/** What a sign-in page says it is: its title, site name and logo text, never the body. */
function claimedName(): string {
  const meta = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content ?? '';
  const logos = [...document.images]
    // "Sign in with Google" buttons carry small brand icons; the site's own logo is larger.
    .filter(
      (img) =>
        /logo/i.test(`${img.alt} ${img.className} ${img.id} ${img.src}`) &&
        img.width >= 48 &&
        !img.closest('button, [role="button"]'),
    )
    .slice(0, 3)
    .map((img) => `${img.alt} ${img.src.split('/').pop() ?? ''}`);
  // A news article's title names whoever the news is about, not the site.
  const article = meta('meta[property="og:type"]') === 'article';
  return [
    article ? '' : document.title,
    meta('meta[property="og:site_name"]'),
    meta('meta[name="application-name"]'),
    ...logos,
  ]
    .join(' ')
    .slice(0, 500);
}

// Sign-in on a fake-looking site (lookalike or fake government address, a page dressed as a brand
// it is not on) is stopped. Asked only on pages with a password field, so others never wake the
// worker; card and ID number fields count too, since fake refund pages ask for those. At load too,
// because password managers fill fields without focusing them. Every frame:
// a sign-in form inside an iframe is locked in place.
{
  let checked = false;
  const check = () => {
    if (checked) return;
    checked = true;
    const brand = loginBrandMismatch(location.href, claimedName());
    void send('security/login', { brand })
      .then((v) => {
        if (v.block) blockLogin(v.reasons, () => send('security/allowLogin', {}));
      })
      .catch(() => undefined);
  };
  addEventListener(
    'focusin',
    (e) => {
      if (e.target instanceof HTMLInputElement && e.target.matches(SENSITIVE_FIELDS)) check();
    },
    true,
  );
  const early = () => {
    if (document.querySelector(SENSITIVE_FIELDS)) check();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', early, { once: true });
  } else early();
}

// A password form posting to another site: reported once, when a password field gets focus.
if (window === window.top) {
  let reported = false;
  addEventListener(
    'focusin',
    (e) => {
      const field = e.target;
      if (reported || !(field instanceof HTMLInputElement) || field.type !== 'password') return;
      if (!field.form?.getAttribute('action')) return;
      // Another host only; the background tells another site from a subdomain of this one.
      let host = '';
      try {
        const target = new URL(field.form.action);
        if (target.protocol === 'http:' || target.protocol === 'https:') host = target.hostname;
      } catch {
        return;
      }
      if (!host || host === location.hostname) return;
      reported = true;
      void send('security/passwordElsewhere', { host }).catch(() => undefined);
    },
    true,
  );
}
