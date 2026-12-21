/**
 * AX-Brain: a 100% local, dependency-free logistic model that scores DOM candidates as ads.
 * Ported from the v4 JS line; model shape, calibration and feature order are unchanged so
 * models already stored by v4.x keep working.
 */

export const FEATURE_NAMES = [
  'isFixedOrSticky', // 0: position fixed or sticky
  'highZIndex', // 1: z-index >= 999 (0.5) or >= 99999 (1.0)
  'hasCrossSiteLink', // 2: cross-site destination or ad click parameters
  'hasBlankTarget', // 3: target="_blank"
  'isIabSize', // 4: standard IAB ad dimensions (+-8px)
  'hasGifOrWebp', // 5: animated .gif or external .webp
  'isEdgeOrCorner', // 6: pageskin geometry or screen edge/corner widget
  'isTransparentCover', // 7: large transparent click curtain
  'hasBaitLanguage', // 8: fake verify, loading, progress or allow bait words
  'hasCloseNoForm', // 9: close control without a real form or password input
  'hasAdTokens', // 10: class/id/data matching ad patterns
  'isLateInjected', // 11: injected after the user interacted
] as const;

export const FEATURE_COUNT = FEATURE_NAMES.length;

/** Roots the brain never learns or promotes to network blocks. */
export const IMMUNE_ROOTS: ReadonlySet<string> = new Set([
  'google.com',
  'googleapis.com',
  'gstatic.com',
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'googlevideo.com',
  'ytimg.com',
  'ggpht.com',
  'youtubei.googleapis.com',
  'twitch.tv',
  'ttvnw.net',
  'jtvnw.net',
  'github.com',
  'githubusercontent.com',
  'cloudflare.com',
  'jsdelivr.net',
  'unpkg.com',
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'discord.com',
  'stripe.com',
  'paypal.com',
  'iyzico.com',
  'paytr.com',
]);

const IAB_DIMENSIONS: readonly (readonly [number, number])[] = [
  [728, 90],
  [970, 90],
  [970, 250],
  [300, 250],
  [300, 600],
  [160, 600],
  [120, 600],
  [468, 60],
  [320, 50],
  [320, 100],
];

export const AD_IFRAME_HINTS = [
  'doubleclick',
  'googlesyndication',
  'adservice',
  'popads',
  'propeller',
  'exoclick',
  'adsterra',
  'monetag',
];

export const BAIT_WORDS = [
  'robot',
  'doğrula',
  'devam et',
  'dokun',
  'yükleniyor',
  'bildirim',
  'izin ver',
  'verify',
  'continue',
  'tap to',
  'loading',
  'allow',
  'update',
  'tıkla',
  'tamam',
];

export const AD_WORD =
  /\b(reklam|ad-?(slot|box|banner|container|wrap|wrapper|zone|space|placement)?|banner-ad|sponsor-ad|pageskin|popunder|vignette|interstitial|adsbox|adslot)\b/i;
export const AD_WORD_FALSE_POSITIVE =
  /\b(upload|download|header|loading|shadow|radio|badge|avatar)\b/i;
export const AD_LINK_PARAMS = /[?&](?:ref|aff|clickid|bannerid|ad_id|out|goto)=/i;
export const AD_LINK_PATHS = /\/(?:afu\.php|click\/)/i;

/** Standard IAB ad slot size, within 8px. */
export function isIabSize(w: number, h: number): boolean {
  return (
    w > 0 &&
    h > 0 &&
    IAB_DIMENSIONS.some(([iw, ih]) => Math.abs(w - iw) <= 8 && Math.abs(h - ih) <= 8)
  );
}

export interface BrainModel {
  version: number;
  weights: number[];
  bias: number;
  threshold: number;
  learningRate: number;
  sampleCount: number;
  lastUpdated: number;
}

export interface Prediction {
  probability: number;
  isAd: boolean;
  rawScore: number;
}

/**
 * Whether `host` belongs to another site than `root`, the page's registrable domain: neither
 * `root` nor one of its subdomains. Empty values are never another site.
 */
const LINKS_KEPT = 5000;
const links = new Map<string, { http: boolean; host: string } | null>();

/**
 * A link address as the scorer reads it, or null when it does not parse. Kept per page: every box
 * around a link asks again, and on a long article that is thousands of times per address.
 */
export function parseLink(href: string): { http: boolean; host: string } | null {
  let link = links.get(href);
  if (link === undefined) {
    try {
      const u = new URL(href, 'http://localhost');
      link = { http: u.protocol.startsWith('http'), host: u.hostname };
    } catch {
      link = null;
    }
    if (links.size >= LINKS_KEPT) links.clear();
    links.set(href, link);
  }
  return link;
}

export function otherSite(host: string, root: string): boolean {
  const h = host.toLowerCase();
  return root !== '' && h !== '' && h !== root && !h.endsWith(`.${root}`);
}

/** Elements inside a hidden ad whose address names the server that delivered it. */
export const AD_SOURCE_SELECTOR = 'iframe[src], img[src], video[src], source[src], embed[src]';

/**
 * The other sites' addresses among `srcs` (resolved `src` values of a hidden ad's frames, images
 * and videos): web addresses only, one per host, at most `max`.
 */
export function adSources(srcs: readonly string[], root: string, max = 8): string[] {
  const out = new Map<string, string>();
  for (const src of srcs) {
    let u: URL;
    try {
      u = new URL(src);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    if (!otherSite(u.hostname, root) || out.has(u.hostname)) continue;
    out.set(u.hostname, `${u.origin}/`);
    if (out.size >= max) break;
  }
  return [...out.values()];
}

export function createDefaultModel(): BrainModel {
  return {
    version: 2,
    // Untrained calibration: catches sticky GIF banners, IAB banners with external links,
    // pageskins, fake loading/verify cards and transparent curtains, while a lone sticky
    // header or a plain IAB-sized image stays below the 0.65 threshold.
    weights: [1.0, 0.8, 1.2, 0.3, 1.6, 1.4, 1.4, 3.0, 1.8, 0.6, 1.8, 0.6],
    bias: -2.0,
    threshold: 0.65,
    learningRate: 0.12,
    sampleCount: 0,
    lastUpdated: Date.now(),
  };
}

/**
 * How far personal training may move each weight and the bias from the shipped model. Without it a
 * long run of one-sided clicks walks the model away from what it was calibrated on.
 */
export const MAX_DRIFT = 2;
const BASE = createDefaultModel();
const weightIn = (w: number, i: number) => {
  const b = BASE.weights[i] ?? 0;
  return clamp(w, Math.max(-4, b - MAX_DRIFT), Math.min(4, b + MAX_DRIFT));
};
const biasIn = (v: number) =>
  clamp(v, Math.max(-5, BASE.bias - MAX_DRIFT), Math.min(2, BASE.bias + MAX_DRIFT));
/** The user may set the hiding threshold in this range. */
export const THRESHOLD_MIN = 0.5;
export const THRESHOLD_MAX = 0.99;

/**
 * A model of the right shape, pulled into the same bounds `train` keeps, or null. Imported files
 * go through here too, so a hand-edited one cannot make AX-Brain hide everything.
 */
export function parseModel(value: unknown): BrainModel | null {
  const fallback = createDefaultModel();
  if (!value || typeof value !== 'object') return null;
  const m = value as Partial<BrainModel>;
  if (
    (m.version ?? 0) < fallback.version ||
    !Array.isArray(m.weights) ||
    m.weights.length !== FEATURE_COUNT ||
    !m.weights.every(Number.isFinite) ||
    !Number.isFinite(m.bias)
  ) {
    return null;
  }
  return {
    version: fallback.version,
    weights: m.weights.map(weightIn),
    bias: biasIn(m.bias as number),
    threshold: Number.isFinite(m.threshold)
      ? clamp(m.threshold as number, THRESHOLD_MIN, THRESHOLD_MAX)
      : fallback.threshold,
    learningRate: Number.isFinite(m.learningRate)
      ? clamp(m.learningRate as number, 0.001, 0.5)
      : fallback.learningRate,
    sampleCount: Number.isFinite(m.sampleCount) ? Math.max(0, m.sampleCount as number) : 0,
    lastUpdated: Number.isFinite(m.lastUpdated) ? (m.lastUpdated as number) : Date.now(),
  };
}

/** Accepts a stored model only when its shape matches; anything else falls back to the default. */
export function normalizeModel(value: unknown): BrainModel {
  return parseModel(value) ?? createDefaultModel();
}

export function sigmoid(z: number): number {
  if (z > 20) return 1;
  if (z < -20) return 0;
  return 1 / (1 + Math.exp(-z));
}

export function predict(features: readonly number[], model: BrainModel): Prediction {
  let z = model.bias;
  const len = Math.min(features.length, model.weights.length);
  for (let i = 0; i < len; i++) z += (model.weights[i] ?? 0) * (features[i] ?? 0);
  const probability = sigmoid(z);
  return { probability, isAd: probability >= model.threshold, rawScore: z };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * One online SGD step. Weights stay in [-4, 4] and bias in [-5, 2], and each within MAX_DRIFT of
 * the shipped model, so a burst of clicks cannot push the model into blocking everything.
 */
export function train(
  features: readonly number[],
  label: 0 | 1,
  model: BrainModel,
  learningRate = model.learningRate,
): BrainModel {
  const error = label - predict(features, model).probability;
  const weights = model.weights.map((w, i) => {
    const next = w + learningRate * error * (features[i] ?? 0);
    return Number.isFinite(next) ? weightIn(next, i) : (BASE.weights[i] ?? 0);
  });
  const bias = model.bias + learningRate * error;
  return {
    ...model,
    weights,
    bias: Number.isFinite(bias) ? biasIn(bias) : BASE.bias,
    sampleCount: model.sampleCount + 1,
    lastUpdated: Date.now(),
  };
}

export interface FeatureContext {
  currentHost?: string;
  /** Registrable domain of the page ("example.co.uk"); the host itself when not given. */
  currentRoot?: string;
  computedStyle?: Pick<CSSStyleDeclaration, 'position' | 'zIndex' | 'opacity' | 'backgroundColor'> &
    Partial<Pick<CSSStyleDeclaration, 'display'>>;
  rect?: Pick<DOMRect, 'width' | 'height' | 'top' | 'left' | 'right' | 'bottom'>;
  viewport?: { width: number; height: number };
  isLateInjected?: boolean;
}

/** 12-element feature vector for a DOM candidate; see FEATURE_NAMES for the order. */
export function extractFeatures(el: Element, context: FeatureContext = {}): number[] {
  const f: number[] = new Array<number>(FEATURE_COUNT).fill(0);
  const currentRoot = context.currentRoot ?? context.currentHost ?? '';
  const style = context.computedStyle ?? getComputedStyle(el);
  const pos = style.position;
  const isFixed = pos === 'fixed';
  const floating = isFixed || pos === 'absolute';

  if (isFixed || pos === 'sticky') f[0] = 1;

  const z = parseInt(style.zIndex || '0', 10) || 0;
  if (z >= 99999) f[1] = 1;
  else if (z >= 999) f[1] = 0.5;

  const rect = context.rect ?? el.getBoundingClientRect();
  const w = rect.width || 0;
  const h = rect.height || 0;

  let hasBlank = false;
  let hasCross = false;
  for (const a of el.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (a.getAttribute('target') === '_blank') hasBlank = true;
    const href = a.href || '';
    // Unparseable href: not evidence either way.
    const link = parseLink(href);
    if (link?.http) {
      if (otherSite(link.host, currentRoot)) hasCross = true;
      if (AD_LINK_PARAMS.test(href) || AD_LINK_PATHS.test(href)) hasCross = true;
    }
    if (hasBlank && hasCross) break;
  }
  if (!hasCross) {
    const src = el.querySelector('iframe')?.getAttribute('src')?.toLowerCase() ?? '';
    if (src && AD_IFRAME_HINTS.some((hint) => src.includes(hint))) hasCross = true;
  }
  if (hasCross) f[2] = 1;
  if (hasBlank) f[3] = 1;

  if (isIabSize(w, h)) f[4] = 1;

  if (el.querySelector('img[src*=".gif"], img[src*=".webp"], [style*=".gif"], [style*=".webp"]')) {
    f[5] = 1;
  }

  const vw = context.viewport?.width ?? (globalThis.innerWidth || 1200);
  const vh = context.viewport?.height ?? (globalThis.innerHeight || 800);
  const atSideEdge = rect.left <= 30 || rect.right >= vw - 30;
  const pageskin = floating && w > 0 && w <= 280 && h >= 380 && atSideEdge;
  const cornerPush =
    floating &&
    z >= 999 &&
    w > 0 &&
    w <= 420 &&
    h > 0 &&
    h <= 260 &&
    (rect.top <= 40 || rect.bottom >= vh - 40) &&
    (rect.left <= 40 || rect.right >= vw - 40);
  if (pageskin || cornerPush) f[6] = 1;

  const text = (el.textContent ?? '').trim();
  const opacity = parseFloat(style.opacity || '1');
  const transparent =
    opacity < 0.15 ||
    style.backgroundColor === 'transparent' ||
    style.backgroundColor === 'rgba(0, 0, 0, 0)';
  if (floating && z >= 999 && w >= 250 && h >= 150 && text.length < 10 && transparent) f[7] = 1;

  const lower = text.toLowerCase();
  if (
    BAIT_WORDS.some((b) => lower.includes(b)) ||
    /\d{1,3}\s*%/.test(lower) ||
    /\b(ok|okay)\b/.test(lower)
  ) {
    f[8] = 1;
  }

  const hasClose = el.querySelector(
    '[class*="close" i], [id*="close" i], [aria-label*="close" i], button',
  );
  const hasForm = el.querySelector('form, input[type="password"], input[type="email"]');
  if (hasClose && !hasForm) f[9] = 1;

  const className = typeof el.className === 'string' ? el.className : '';
  const tokens = `${el.id} ${className} ${el.getAttribute('data-ad') ?? ''}`.toLowerCase();
  if (AD_WORD.test(tokens) && (!AD_WORD_FALSE_POSITIVE.test(tokens) || AD_WORD.test(el.id))) {
    f[10] = 1;
  }

  if (context.isLateInjected) f[11] = 1;
  return f;
}
