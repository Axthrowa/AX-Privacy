import { describe, expect, it } from 'vitest';
import {
  callersOf,
  isAccountLabel,
  isForeignPopup,
  isLinkHijack,
  isScriptLink,
  isSignInLabel,
  isSignInUrl,
  isSignOutLabel,
  isTabUnder,
  isTabUnderRedirect,
  shouldBlockOpen,
} from '../engines/popup/click.ts';

const page = 'https://netprime.me/watch';

describe('shouldBlockOpen', () => {
  it('blocks a page opening itself or a file in a new window, the pop-under trick', () => {
    expect(shouldBlockOpen(page, page, null, false)).toBe(true);
    expect(shouldBlockOpen(page, `${page}#x`, null, false, { onControl: true, callers: [] })).toBe(
      true,
    );
    expect(shouldBlockOpen(page, 'https://netprime.me/img/logo.png', null, false)).toBe(true);
    // A link the user clicked still opens.
    expect(shouldBlockOpen(page, page, page, false)).toBe(false);
    expect(shouldBlockOpen(page, 'https://netprime.me/other', null, false)).toBe(false);
  });

  it('blocks a third-party or blank window opened from a click that was not that link', () => {
    expect(shouldBlockOpen(page, 'https://ads.example/landing', null, false)).toBe(true);
    expect(shouldBlockOpen(page, 'about:blank', null, false)).toBe(true);
    expect(shouldBlockOpen(page, 'https://ads.example/a', 'https://netprime.me/title', false)).toBe(
      true,
    );
  });

  it('blocks window.open() with no URL, which a script fills in afterwards', () => {
    expect(shouldBlockOpen(page, '', null, false)).toBe(true);
    expect(shouldBlockOpen(page, '', 'https://netprime.me/title', false)).toBe(true);
  });

  it('allows the clicked link after the page wrapped it or added to it', () => {
    const link = 'https://click.mailer.example/ls?u=abc';
    const wrapped = `https://redirect.mail.example/url?q=${encodeURIComponent(link)}`;
    expect(shouldBlockOpen(page, wrapped, link, false)).toBe(false);
    expect(shouldBlockOpen(page, 'https://click.mailer.example/ls?u=abc&x=1', link, false)).toBe(
      false,
    );
    expect(shouldBlockOpen(page, link, wrapped, false)).toBe(false);
    expect(shouldBlockOpen(page, 'https://ads.example/a', link, false)).toBe(true);
  });

  it('allows the link under the cursor, and any same-site window', () => {
    expect(
      shouldBlockOpen(page, 'https://fine.example/out', 'https://fine.example/out', false),
    ).toBe(false);
    expect(shouldBlockOpen(page, 'https://www.netprime.me/player', null, false)).toBe(false);
    expect(shouldBlockOpen(page, '/player', null, false)).toBe(false);
  });

  it('blocks a full-page third-party overlay even when the opened URL is that overlay', () => {
    expect(shouldBlockOpen(page, 'https://ads.example/a', 'https://ads.example/a', true)).toBe(
      true,
    );
  });

  const button = (...callers: string[]) => ({ onControl: true, callers });

  it('lets a button on the page open a window with the page own code', () => {
    const share = 'https://share.example/post';
    expect(shouldBlockOpen(page, share, null, false, button())).toBe(false);
    expect(shouldBlockOpen(page, share, null, false, button('https://netprime.me/app.js'))).toBe(
      false,
    );
    expect(
      shouldBlockOpen(page, share, null, false, button('https://cdn.netprime-static.com/a.js')),
    ).toBe(false);
  });

  it('blocks an ad script hooking the same button, and lets an SDK open its own site', () => {
    const ad = 'https://coronisoralogy.cfd/x';
    expect(shouldBlockOpen(page, ad, null, false, button('https://lt.bollingpatties.com/r'))).toBe(
      true,
    );
    expect(
      shouldBlockOpen(
        page,
        'https://sdk.example/login',
        null,
        false,
        button('https://cdn.sdk.example/sdk.js'),
      ),
    ).toBe(false);
  });

  it('never blocks sign-in, payment and sharing destinations', () => {
    for (const dest of [
      'https://accounts.google.com/o/oauth2/v2/auth?client_id=1&ux_mode=popup',
      'https://www.facebook.com/v25.0/dialog/oauth?app_id=1&display=popup',
      'https://accounts.google.com/o/oauth2/auth',
      'https://www.facebook.com/sharer/sharer.php',
      'https://www.paypal.com/checkout',
    ]) {
      expect(shouldBlockOpen(page, dest, null, false)).toBe(false);
      expect(
        shouldBlockOpen(page, dest, null, false, button('https://cdn.other.example/a.js')),
      ).toBe(false);
    }
  });

  it('still blocks a click on empty page space, whoever asks', () => {
    expect(
      shouldBlockOpen(page, 'https://ads.example/a', null, false, {
        onControl: false,
        callers: ['https://netprime.me/app.js'],
      }),
    ).toBe(true);
  });

  const sdk = 'https://cdn.unknown-sdk.example/sdk.js';
  const idp = 'https://id.unknown-idp.example';

  it('opens a sign-in address even when an unknown SDK asks for it', () => {
    for (const dest of [
      `${idp}/oauth2/v2.0/authorize?client_id=1&redirect_uri=x`,
      `${idp}/start?SAMLRequest=abc`,
      'https://shop-1.firebaseapp.com/__/auth/handler?authType=signInViaPopup',
      'https://store.steampowered.com/openid/login',
    ]) {
      expect(shouldBlockOpen(page, dest, null, false, button(sdk)), dest).toBe(false);
      // The page's own /login link that a script turns into a window.
      expect(shouldBlockOpen(page, dest, 'https://netprime.me/login', false), dest).toBe(false);
    }
  });

  it('takes a bare /login or /checkout address only from a click on a control', () => {
    expect(shouldBlockOpen(page, `${idp}/login`, null, false, button(sdk))).toBe(false);
    expect(shouldBlockOpen(page, `${idp}/login`, null, false)).toBe(true);
  });

  it('opens a blank or unknown window from a button that says sign in, pay or share', () => {
    const labelled = (label: string) => ({ ...button(sdk), label });
    for (const dest of ['', 'about:blank', `${idp}/x`]) {
      expect(shouldBlockOpen(page, dest, null, false, labelled('GİRİŞ YAP')), dest).toBe(false);
      expect(shouldBlockOpen(page, dest, null, false, labelled('Play now')), dest).toBe(true);
    }
  });

  it('opens a blank window for a known sign-in SDK', () => {
    expect(
      shouldBlockOpen(page, '', null, false, button('https://www.gstatic.com/firebasejs/a.js')),
    ).toBe(false);
  });

  it('counts a host that serves the page its stylesheets as the site own code', () => {
    const own = { ...button('https://cdn.dsm.example/app.js') };
    expect(shouldBlockOpen(page, `${idp}/x`, null, false, own)).toBe(true);
    expect(
      shouldBlockOpen(page, `${idp}/x`, null, false, {
        ...own,
        styleHosts: ['https://static.dsm.example/main.css'],
      }),
    ).toBe(false);
  });

  it('never lets sign-in signs excuse a pop-under address or a page-wide overlay', () => {
    const click = { ...button(sdk), label: 'Giriş yap' };
    expect(shouldBlockOpen(page, 'https://a.example/afu.php?client_id=1', null, false, click)).toBe(
      true,
    );
    const dest = `${idp}/oauth/authorize?client_id=1&redirect_uri=x`;
    expect(shouldBlockOpen(page, dest, dest, true, click)).toBe(true);
  });

  it('strict mode ignores the softer signs, relaxed mode blocks only clear ads', () => {
    const click = { ...button(sdk), label: 'Giriş yap' };
    expect(shouldBlockOpen(page, `${idp}/x`, null, false, click, 'strict')).toBe(true);
    expect(shouldBlockOpen(page, `${idp}/x`, null, false, undefined, 'relaxed')).toBe(false);
    expect(shouldBlockOpen(page, 'https://a.example/afu.php', null, false, click, 'relaxed')).toBe(
      true,
    );
    expect(shouldBlockOpen(page, page, null, false, undefined, 'relaxed')).toBe(true);
  });

  it('reads script URLs off a stack and spots links that only run a script', () => {
    expect(
      callersOf(
        'Error\n at j4 (https://lt.bollingpatties.com/raopfHgJ6uO/vWlLn:1:65581)\n at <anonymous>:3:1\n at https://a.example/b.js?x=1:2:3',
      ),
    ).toEqual(['https://lt.bollingpatties.com/raopfHgJ6uO/vWlLn', 'https://a.example/b.js?x=1']);
    expect(isScriptLink(page, '#')).toBe(true);
    expect(isScriptLink(page, 'javascript:void(0)')).toBe(true);
    expect(isScriptLink(page, 'https://netprime.me/title')).toBe(false);
  });
});

describe('sign-in signs', () => {
  it('reads labels in both languages, whatever the case', () => {
    for (const t of [
      'Giriş Yap',
      'GİRİŞ',
      'OTURUM AÇ',
      'Kayıt ol',
      'KAYIT OL',
      'SIGN IN',
      'Log in',
    ])
      expect(isSignInLabel(t), t).toBe(true);
    for (const t of [
      'Google ile devam et',
      'Google hesabınla bağlan',
      'Facebook hesabınızla devam edin',
      'Continue with Apple',
      'Ödeme yap',
      'Paylaş',
      'Pay now',
    ])
      expect(isSignInLabel(t), t).toBe(true);
    for (const t of ['', 'Play', 'Download', 'İndir', 'Hemen izle', 'Dugme', 'Display'])
      expect(isSignInLabel(t), t).toBe(false);
    // A paragraph that mentions signing in is not a button.
    expect(isSignInLabel(`giriş yap ${'x'.repeat(80)}`)).toBe(false);
  });

  it('tells signing in from registering, paying and sharing', () => {
    for (const t of [
      'Giriş',
      'GİRİŞ YAPIN',
      'Google ile devam et',
      'Telefonla giriş yap',
      'Log in',
    ])
      expect(isAccountLabel(t), t).toBe(true);
    for (const t of ['Üye ol', 'Güncel giriş', 'Öde', 'Share', 'Continue with ads', 'Devam et', ''])
      expect(isAccountLabel(t), t).toBe(false);
  });

  it('knows the button that signs out, which only a site with an account shows', () => {
    for (const t of [
      'Çıkış Yap',
      'ÇIKIŞ YAP',
      'Güvenli Çıkış',
      'Oturumu kapat',
      'Log out',
      'Sign out',
    ])
      expect(isSignOutLabel(t), t).toBe(true);
    for (const t of ['Çıkış', 'Kapat', 'Close', 'Sign up', 'Outlet', 'Giriş Yap', ''])
      expect(isSignOutLabel(t), t).toBe(false);
  });

  it('tells sign-in addresses from ad landings', () => {
    expect(isSignInUrl('https://id.example/connect/authorize?client_id=1')).toBe(true);
    expect(isSignInUrl('https://ads.example/landing?client_id=1')).toBe(false);
    expect(isSignInUrl('https://ads.example/authorship')).toBe(false);
    expect(isSignInUrl('https://ads.example/c?u=/oauth/authorize')).toBe(false);
    expect(isSignInUrl('about:blank')).toBe(false);
  });
});

describe('isTabUnder', () => {
  const link = 'https://netprime.me/title/9';
  it('flags a script opening the clicked same-tab link in a new tab', () => {
    expect(isTabUnder(page, link, link, false)).toBe(true);
    expect(isTabUnder(page, `${link}#t`, link, false)).toBe(true);
  });
  it('leaves new-tab links, other windows and the page itself alone', () => {
    expect(isTabUnder(page, link, link, true)).toBe(false);
    expect(isTabUnder(page, 'https://netprime.me/other', link, false)).toBe(false);
    expect(isTabUnder(page, link, null, false)).toBe(false);
    expect(isTabUnder(page, page, page, false)).toBe(false);
  });
});

describe('isTabUnderRedirect', () => {
  const out = 'https://news.example/story';
  it('flags the tab left behind being sent to another site', () => {
    expect(isTabUnderRedirect(page, 'https://ads.example/landing', out)).toBe(true);
    expect(isTabUnderRedirect(page, 'https://ads.example/landing', null)).toBe(true);
  });
  it('lets the clicked link and the same site through', () => {
    expect(isTabUnderRedirect(page, `${out}#top`, out)).toBe(false);
    expect(isTabUnderRedirect(page, 'https://netprime.me/next', out)).toBe(false);
  });
  it('lets the site move on to a sign-in or payment host after a login window', () => {
    expect(isTabUnderRedirect(page, 'https://accounts.google.com/signin', null)).toBe(false);
    expect(isTabUnderRedirect(page, 'https://sso.example/oauth2/authorize?x=1', null)).toBe(false);
    expect(isTabUnderRedirect(page, 'https://www.paypal.com/checkoutnow', out)).toBe(false);
  });
});

describe('same site under a country suffix', () => {
  it('keeps subdomains of short names together, and co.uk-style names apart', () => {
    expect(isForeignPopup('https://www.gmx.de/', 'https://hilfe.gmx.de/x')).toBe(false);
    expect(
      isLinkHijack('https://www.zdf.de/', 'https://mediathek.zdf.de/y', 'https://www.zdf.de/x'),
    ).toBe(false);
    expect(isForeignPopup('https://www.bbc.co.uk/', 'https://account.bbc.co.uk/')).toBe(false);
    expect(isForeignPopup('https://a.co.uk/', 'https://b.co.uk/')).toBe(true);
    expect(isForeignPopup('https://www.ntv.com.tr/', 'https://ads.example.com.tr/')).toBe(true);
  });
});

describe('isLinkHijack', () => {
  const next = 'https://netprime.me/title/9';
  it('flags an on-site link swapped for another site', () => {
    expect(isLinkHijack(page, 'https://ads.example.cn/index.html', next)).toBe(true);
  });
  it('lets the link itself, outside links and sign-in hosts through', () => {
    expect(isLinkHijack(page, next, next)).toBe(false);
    expect(isLinkHijack(page, 'https://ads.example.cn/', 'https://news.example/a')).toBe(false);
    expect(isLinkHijack(page, 'https://accounts.google.com/o/oauth2', next)).toBe(false);
    expect(isLinkHijack(page, 'https://ads.example.cn/', null)).toBe(false);
    expect(isLinkHijack(page, 'https://id.example/oauth2/authorize?client_id=1', next)).toBe(false);
  });
});
