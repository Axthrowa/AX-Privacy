import { describe, expect, it } from 'vitest';
import {
  callersOf,
  isLinkHijack,
  isScriptLink,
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
  });
});
