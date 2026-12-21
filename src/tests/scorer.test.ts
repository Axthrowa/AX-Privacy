import { describe, expect, it } from 'vitest';
import { createDefaultModel, train, FEATURE_COUNT } from '../engines/brain/brain.ts';
import { isSafePlatform, scoreElement, type ScoreContext } from '../engines/brain/scorer.ts';

interface MockOpts {
  tag?: string;
  id?: string;
  className?: string;
  text?: string;
  links?: string[];
  /** querySelector(sel) finds something when sel contains one of these. */
  contains?: string[];
  /** closest(sel) finds something when sel contains one of these. */
  inside?: string[];
  inputs?: number;
  attrs?: Record<string, string>;
  /** Texts of the buttons inside. */
  buttons?: string[];
  /** The dialog around it. */
  dialog?: Element;
  href?: string;
  /** Child elements; none by default. */
  kids?: number;
}

function el(o: MockOpts): Element {
  const links = (o.links ?? []).map((href) => ({ href, getAttribute: () => null }));
  return {
    tagName: (o.tag ?? 'div').toUpperCase(),
    childElementCount: o.kids ?? 0,
    id: o.id ?? '',
    className: o.className ?? '',
    textContent: o.text ?? '',
    getAttribute: (n: string) => o.attrs?.[n] ?? null,
    hasAttribute: (n: string) => n in (o.attrs ?? {}),
    attributes: Object.keys(o.attrs ?? {}).map((name) => ({ name })),
    parentElement: null,
    children: [],
    shadowRoot: null,
    getRootNode: () => ({}),
    href: o.href,
    closest: (sel: string) =>
      sel.includes('dialog')
        ? (o.dialog ?? null)
        : (o.inside ?? []).some((k) => sel.includes(k))
          ? {}
          : null,
    querySelector: (sel: string) =>
      (o.contains ?? []).some((k) => sel.includes(k))
        ? { getAttribute: () => null, getBoundingClientRect: () => ({ width: 0, height: 0 }) }
        : null,
    querySelectorAll: (sel: string) =>
      sel === 'a[href]'
        ? links
        : sel.startsWith('button')
          ? (o.buttons ?? []).map((textContent) => ({ textContent, getAttribute: () => null }))
          : new Array(sel.includes('input') ? (o.inputs ?? 0) : 0),
  } as unknown as Element;
}

const style = (s: Partial<CSSStyleDeclaration>) =>
  ({ position: 'static', zIndex: 'auto', opacity: '1', backgroundColor: 'white', ...s }) as Pick<
    CSSStyleDeclaration,
    'position' | 'zIndex' | 'opacity' | 'backgroundColor'
  >;
const rect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

const base = (extra: Partial<ScoreContext> = {}): ScoreContext => ({
  currentHost: 'news.example.com',
  currentRoot: 'example.com',
  model: null,
  viewport: { width: 1200, height: 800 },
  computedStyle: style({}),
  rect: rect(100, 100, 600, 400),
  ...extra,
});

describe('scoreElement: the page itself stays', () => {
  const image = { contains: ['.webp'] };
  const other = 'https://partner.example.net/';

  it('keeps an app shell that fills the window before its content has loaded', () => {
    const shell = { ...image, text: 'Explore Pricing Log in', links: [other] };
    const full = { rect: rect(0, 0, 1200, 800) };
    const relative = base({ ...full, computedStyle: style({ position: 'relative' }) });
    expect(scoreElement(el(shell), relative).shouldHide).toBe(false);
    const fixed = base({ ...full, computedStyle: style({ position: 'fixed' }) });
    expect(scoreElement(el(shell), fixed).shouldHide).toBe(true);
  });

  it('keeps a sticky menu with WebP icons, and still hides a sticky ad', () => {
    const sticky = base({ computedStyle: style({ position: 'sticky' }) });
    const hides = (o: MockOpts) => scoreElement(el(o), sticky).shouldHide;
    expect(hides({ ...image, links: ['https://news.example.com/a'] })).toBe(false);
    expect(hides({ ...image, links: [other] })).toBe(true);
    expect(hides({ contains: ['.gif'] })).toBe(true);
  });

  it('keeps a sticky top bar with the logo link home and a social link', () => {
    const hides = (links: string[], height = 55) =>
      scoreElement(
        el({ links }),
        base({
          computedStyle: style({ position: 'sticky', zIndex: '1041' }),
          rect: rect(0, 0, 1200, height),
        }),
      ).shouldHide;
    const social = 'https://www.youtube.com/channel/x';
    expect(hides(['https://news.example.com/', social])).toBe(false);
    // An ad bar links out, or to a page of the site, and a tall layer is no bar.
    expect(hides([social])).toBe(true);
    expect(hides(['https://news.example.com/kampanya', social])).toBe(true);
    expect(hides(['https://news.example.com/', social], 700)).toBe(true);
  });

  it('keeps a slide or card in the page that links to a partner site', () => {
    const card = { links: [other] };
    expect(scoreElement(el({ ...image, ...card }), base()).shouldHide).toBe(false);
    expect(scoreElement(el({ contains: ['.gif'], ...card }), base()).shouldHide).toBe(true);
  });
});

describe('scoreElement: sign-in boxes stay', () => {
  // Fixed, on top, with a bait word and a button: hidden unless it is about signing in.
  const layer = base({ computedStyle: style({ position: 'fixed', zIndex: '99999' }) });
  const bait = { text: 'Devam etmek için dokunun', contains: ['button'] };
  const hides = (o: MockOpts, ctx = layer) => scoreElement(el({ ...bait, ...o }), ctx).shouldHide;

  it('keeps a box with only "continue with Google" or sign-in buttons', () => {
    expect(hides({ buttons: ['Kapat'] })).toBe(true);
    for (const label of [
      'Google ile devam et',
      'Continue with Apple',
      'Giriş Yap',
      'GİRİŞ',
      'Log in',
    ])
      expect(hides({ buttons: ['×', label] }), label).toBe(false);
    const oauth = 'https://accounts.google.com/o/oauth2/auth?client_id=1';
    expect(hides({ buttons: ['Giriş yap'], links: [oauth] })).toBe(false);
  });

  it('keeps a box asking for a phone number or a one-time code', () => {
    expect(hides({ contains: ['button', 'input[type="tel"]'] })).toBe(false);
    expect(hides({ contains: ['button', 'one-time-code'] })).toBe(false);
  });

  it('keeps a box holding a sign-in provider frame', () => {
    expect(hides({ contains: ['button', 'accounts.google.com/gsi'] })).toBe(false);
  });

  it('keeps the parts of a sign-in dialog, such as its QR code', () => {
    const dialog = el({ buttons: ['Telefonla giriş yap'] });
    expect(hides({ dialog })).toBe(false);
    expect(hides({ dialog: el({ buttons: ['Tamam'] }) })).toBe(true);
  });

  it('keeps a lone sign-in button the size of an ad', () => {
    const ctx = base({ rect: rect(100, 100, 320, 50) });
    const href = 'https://id.other.net/oauth2/authorize?client_id=1';
    const link = { tag: 'a', href, links: [href], text: 'Google ile devam et' };
    expect(scoreElement(el(link), ctx).shouldHide).toBe(false);
  });

  it('still hides betting ads that say sign in, and "continue" baits', () => {
    expect(hides({ buttons: ['Giriş yap'], links: ['https://bet.other.net/'] })).toBe(true);
    expect(hides({ buttons: ['Giriş yap'], links: ['https://news.example.com/x?clickid=1'] })).toBe(
      true,
    );
    expect(hides({ buttons: ['Giriş yap'], className: 'ad-banner' })).toBe(true);
    for (const label of ['Güncel giriş', 'Üye ol', 'Reklam ile devam et', 'Continue with ads'])
      expect(hides({ buttons: [label] }), label).toBe(true);
  });
});

describe('scoreElement: ads are hidden', () => {
  it('fixed GIF banner with an external destination', () => {
    const r = scoreElement(
      el({ contains: ['img[src*=".gif"]'], links: ['https://ads.other.net/x'] }),
      base({ computedStyle: style({ position: 'fixed' }), rect: rect(0, 700, 500, 80) }),
    );
    expect(r.shouldHide).toBe(true);
  });

  it('IAB 728x90 with a cross-site link', () => {
    const r = scoreElement(
      el({ links: ['https://tracker.net/c'] }),
      base({ rect: rect(200, 0, 728, 90) }),
    );
    expect(r.reasons).toContain('iab-dimension');
    expect(r.shouldHide).toBe(true);
  });

  it('pageskin: narrow, tall, stuck to the edge', () => {
    const r = scoreElement(
      el({ contains: ['img[src*=".gif"]'], links: ['https://casino.net/?aff=1'] }),
      base({ computedStyle: style({ position: 'absolute' }), rect: rect(0, 0, 200, 900) }),
    );
    expect(r.shouldHide).toBe(true);
  });

  it('invisible click curtain', () => {
    const r = scoreElement(
      el({}),
      base({
        computedStyle: style({ position: 'fixed', zIndex: '9999', backgroundColor: 'transparent' }),
        rect: rect(0, 0, 1200, 800),
      }),
    );
    expect(r.reasons).toContain('invisible-click-curtain');
    expect(r.shouldHide).toBe(true);
  });

  it('fake "%87 Yükleniyor... dokunun" vignette', () => {
    const r = scoreElement(
      el({ text: '%87 Yükleniyor... Devam etmek için dokunun', contains: ['button'] }),
      base({ computedStyle: style({ position: 'fixed', zIndex: '99999' }) }),
    );
    expect(r.shouldHide).toBe(true);
  });

  it('corner push card ("Ben robot değilim / Bildirimlere izin ver")', () => {
    const r = scoreElement(
      el({ text: 'Ben robot değilim. Bildirimlere izin ver', links: ['https://push.net/a'] }),
      base({
        computedStyle: style({ position: 'fixed', zIndex: '2000' }),
        rect: rect(860, 20, 320, 120),
      }),
    );
    expect(r.shouldHide).toBe(true);
  });

  it('AX-Brain lifts a learned shape over the line on its own', () => {
    const subject = el({});
    const ctx = base({ computedStyle: style({ position: 'sticky' }), rect: rect(0, 0, 300, 50) });
    expect(scoreElement(subject, ctx).shouldHide).toBe(false);
    let model = createDefaultModel();
    const f = new Array<number>(FEATURE_COUNT).fill(0);
    f[0] = 1;
    for (let i = 0; i < 40; i++) model = train(f, 1, model, 0.5);
    const r = scoreElement(subject, { ...ctx, model, mlp: null });
    expect(r.reasons).toContain('ax-brain-model');
    expect(r.shouldHide).toBe(true);
  });

  it('AX-Brain alone does not hide below 0.85, it only adds weight', () => {
    const subject = el({});
    const ctx = base({ computedStyle: style({ position: 'sticky' }), rect: rect(0, 0, 300, 50) });
    // sigmoid(0.85) ≈ 0.70: over the 0.65 threshold, under the bar for acting alone.
    const unsure = {
      ...createDefaultModel(),
      weights: new Array<number>(FEATURE_COUNT).fill(0),
      bias: 0.85,
    };
    const r = scoreElement(subject, { ...ctx, model: unsure, mlp: null });
    expect(r.reasons).toContain('ax-brain-model');
    expect(r.shouldHide).toBe(false);
  });
});

describe('scoreElement: real content is never hidden', () => {
  const fixedAd = base({
    computedStyle: style({ position: 'fixed', zIndex: '99999' }),
    rect: rect(200, 0, 728, 90),
  });
  const cases: [string, MockOpts][] = [
    ['login modal', { contains: ['input[type="password"]'], text: 'Verify your account' }],
    ['video player', { contains: ['video'], links: ['https://cdn.net/v'] }],
    ['form', { inputs: 3 }],
    ['nav tag', { tag: 'nav' }],
    ['article tag', { tag: 'article' }],
    ['long article', { text: 'x'.repeat(500), links: ['https://other.net'] }],
    ['upload button class', { className: 'upload-button ad-box' }],
    ['download badge class', { className: 'download-badge' }],
    ['YouTube guide', { inside: ['ytd-guide-renderer'] }],
    ['inside a player', { inside: ['[class*="player"]'] }],
    ['picker UI', { inside: ['nexus-picker'] }],
  ];
  for (const [name, opts] of cases) {
    it(name, () => {
      const r = scoreElement(el({ links: ['https://tracker.net/c'], ...opts }), fixedAd);
      expect(r.shouldHide).toBe(false);
    });
  }

  it('a plain sticky header with its own links stays', () => {
    const r = scoreElement(
      el({ links: ['https://news.example.com/sport', 'https://www.example.com/'] }),
      base({ computedStyle: style({ position: 'sticky' }), rect: rect(0, 0, 1200, 60) }),
    );
    expect(r.shouldHide).toBe(false);
  });
});

describe('scoreElement: cost on large pages', () => {
  it('reads each link address once, however many boxes around it are scored', () => {
    // A long article: every box around a link scores it again, so parsing is what adds up. The
    // site's own links: ad-like boxes go on to the sign-in check, which reads them once more.
    const hrefs = Array.from({ length: 20 }, (_, i) => `https://news.example.com/cost-${i}`);
    const model = createDefaultModel();
    const Real = URL;
    let parsed = 0;
    globalThis.URL = class extends Real {
      constructor(url: string | URL, base?: string | URL) {
        super(url, base);
        if (String(url).includes('cost-')) parsed++;
      }
    } as typeof URL;
    try {
      for (let i = 0; i < 30; i++) scoreElement(el({ links: hrefs }), base({ model }));
    } finally {
      globalThis.URL = Real;
    }
    expect(parsed).toBeLessThanOrEqual(hrefs.length);
  });
});

describe('scoreElement: running text', () => {
  const inline = base({ computedStyle: style({ display: 'inline' }), model: createDefaultModel() });

  it('skips a word or a link inside a paragraph without looking into it', () => {
    let looked = 0;
    const word = el({ tag: 'span', text: 'Sponsored', links: ['https://partner.example.net/'] });
    const watched = new Proxy(word, {
      get: (t, k) => {
        if (k === 'querySelector' || k === 'querySelectorAll' || k === 'closest') looked++;
        return Reflect.get(t, k) as unknown;
      },
    });
    expect(scoreElement(watched, inline).reasons).toEqual(['inline-text']);
    expect(scoreElement(el({ tag: 'a', text: 'more' }), inline).reasons).toEqual(['inline-text']);
    expect(looked).toBe(0);
  });

  it('still scores a box: one with children, set apart, raised or named as an ad', () => {
    const scored = (o: MockOpts, s: Partial<CSSStyleDeclaration> = {}) =>
      !scoreElement(el({ tag: 'span', ...o }), {
        ...inline,
        computedStyle: style({ display: 'inline', ...s }),
      }).reasons.includes('inline-text');
    expect(scored({ kids: 1 })).toBe(true);
    expect(scored({ tag: 'div' })).toBe(true);
    expect(scored({}, { display: 'inline-block' })).toBe(true);
    expect(scored({}, { position: 'absolute' })).toBe(true);
    expect(scored({}, { zIndex: '9999' })).toBe(true);
    expect(scored({ className: 'ad-banner' })).toBe(true);
  });
});

describe('isSafePlatform', () => {
  it('matches big platforms and their subdomains only', () => {
    expect(isSafePlatform('www.youtube.com')).toBe(true);
    expect(isSafePlatform('x.com')).toBe(true);
    expect(isSafePlatform('notx.com')).toBe(false);
    expect(isSafePlatform('news.example.com')).toBe(false);
  });
});
