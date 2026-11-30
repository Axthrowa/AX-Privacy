import { isWallText } from '../engines/adblock/wall.ts';

/**
 * Takes down "disable your ad blocker" walls: the box on top of the middle of the page, its dark
 * backdrop, the scroll lock and the blur the page puts on its content. The ad blocker stays on.
 * Top frame only: walls cover the page, not an embed.
 */
const HIDE = 'display:none!important;visibility:hidden!important;pointer-events:none!important';
/** Walls can come a while after load; the page is watched this long. */
const WATCH_MS = 30_000;

const onTop = (el: Element) => {
  const s = getComputedStyle(el);
  return s.position === 'fixed' || (s.position === 'absolute' && Number(s.zIndex) >= 100);
};

/** The outermost layer above the page holding `el`: the wall with its frame, not just its text. */
function layerOf(el: Element): HTMLElement | null {
  let layer: HTMLElement | null = null;
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    if (n instanceof HTMLElement && onTop(n)) layer = n;
  }
  return layer;
}

function hide(el: HTMLElement): void {
  el.setAttribute('data-ax-wall', '1');
  el.style.cssText += `;${HIDE}`;
}

/** What sits on top at the middle of the window and is not page content. */
function topLayers(): HTMLElement[] {
  const out = new Set<HTMLElement>();
  for (const [x, y] of [
    [0.5, 0.5],
    [0.5, 0.3],
    [0.5, 0.7],
  ] as const) {
    const el = document.elementFromPoint(innerWidth * x, innerHeight * y);
    const layer = el && layerOf(el);
    if (layer) out.add(layer);
  }
  return [...out];
}

const coversWindow = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9;
};

function release(): void {
  for (const n of [document.documentElement, document.body]) {
    const s = getComputedStyle(n);
    if (s.overflowY === 'hidden' || s.overflow === 'hidden') {
      n.style.setProperty('overflow', 'auto', 'important');
    }
    if (n === document.body && s.position === 'fixed') {
      n.style.setProperty('position', 'static', 'important');
    }
  }
  // Pages blur or dim their content behind the wall.
  for (const child of document.body.children) {
    if (child instanceof HTMLElement && /blur/.test(getComputedStyle(child).filter)) {
      child.style.setProperty('filter', 'none', 'important');
    }
  }
}

function check(): void {
  if (!document.body) return;
  let found = false;
  for (const layer of topLayers()) {
    // A whole app laid out as one fixed layer is page content, and costly to read.
    if (layer.getElementsByTagName('*').length > 300 || !isWallText(layer.innerText)) continue;
    hide(layer);
    found = true;
  }
  if (!found) return;
  // The backdrop is often a separate full-window layer with nothing to read on it.
  for (const layer of topLayers()) {
    if (coversWindow(layer) && layer.innerText.trim().length < 40) hide(layer);
  }
  release();
}

if (window === top) {
  let queued = false;
  const soon = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      check();
    }, 300);
  };
  const start = () => {
    check();
    const observer = new MutationObserver(soon);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'open'],
    });
    setTimeout(() => observer.disconnect(), WATCH_MS);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
