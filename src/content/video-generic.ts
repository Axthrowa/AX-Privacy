import {
  AD_VIDEO_SELECTOR,
  PLAYER_GLOBALS,
  pruneFluidOptions,
  pruneJwConfig,
  pruneKtFlashvars,
  stripAdBreaks,
} from '../engines/video/generic.ts';

// MAIN world. Sleeps until the page loads a known player (JW Player, hls.js, Shaka, dash.js,
// Video.js, Fluid Player, KVS); only then are HLS playlists filtered and ad videos wound to their
// end, so pages without a player pay nothing. Any failure leaves the player as it was.

const POLL_MS = 500;
let awake = false;

function wake() {
  if (awake) return;
  awake = true;
  hookPlaylists();
  document.addEventListener('playing', noteContent, true);
  setInterval(windAdVideos, POLL_MS);
}

/**
 * Sources that played outside an ad break. Players keep the content <video> inside the ad-flagged
 * container during a mid-roll; winding it would jump the film to its end.
 */
const contentSources = new Set<string>();
function noteContent(e: Event) {
  const v = e.target;
  if (v instanceof HTMLVideoElement && v.currentSrc && !v.matches(AD_VIDEO_SELECTOR)) {
    contentSources.add(v.currentSrc);
  }
}

const safeStrip = (text: string) => {
  try {
    return stripAdBreaks(text);
  } catch {
    return text;
  }
};

/** Playlists arrive as text through fetch or XMLHttpRequest; only ones starting `#EXTM3U` change. */
function hookPlaylists() {
  const text = Response.prototype.text;
  Response.prototype.text = function (this: Response) {
    return text.call(this).then((t) => (t.startsWith('#EXTM3U') ? safeStrip(t) : t));
  };
  const XHR = XMLHttpRequest.prototype;
  const seen = new WeakMap<XMLHttpRequest, [string, string]>();
  for (const prop of ['responseText', 'response'] as const) {
    const desc = Object.getOwnPropertyDescriptor(XHR, prop);
    const get = desc?.get;
    if (!desc || !get) continue;
    Object.defineProperty(XHR, prop, {
      ...desc,
      get(this: XMLHttpRequest) {
        const raw: unknown = get.call(this);
        if (typeof raw !== 'string' || !raw.startsWith('#EXTM3U') || this.readyState !== 4) {
          return raw;
        }
        const cached = seen.get(this);
        if (cached?.[0] === raw) return cached[1];
        const out = safeStrip(raw);
        seen.set(this, [raw, out]);
        return out;
      },
    });
  }
}

/** A separate ad <video> (pre-roll): muted and moved to its end, so the player goes on. */
function windAdVideos() {
  for (const v of document.querySelectorAll<HTMLVideoElement>(AD_VIDEO_SELECTOR)) {
    if (contentSources.has(v.currentSrc)) continue;
    if (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.25) {
      v.muted = true;
      v.currentTime = v.duration;
    }
  }
}

const wrappedApis = new WeakSet<object>();
function wrapJw(value: unknown): unknown {
  if (typeof value !== 'function') return value;
  return new Proxy(value, {
    apply(target, thisArg, args) {
      const api: unknown = Reflect.apply(target, thisArg, args);
      if (typeof api === 'object' && api !== null && !wrappedApis.has(api)) {
        const a = api as { setup?: (config: unknown) => unknown };
        const setup = a.setup;
        if (typeof setup === 'function') {
          wrappedApis.add(api);
          a.setup = function (this: unknown, config: unknown) {
            try {
              pruneJwConfig(config);
            } catch {
              // A frozen config: play it as given.
            }
            return setup.call(this, config);
          };
        }
      }
      return api;
    },
  });
}

/** A player function whose argument `at` carries the ad settings: pruned before each call. */
function wrapArg(value: unknown, at: number, prune: (arg: unknown) => boolean): unknown {
  if (typeof value !== 'function') return value;
  return new Proxy(value, {
    apply(target, thisArg, args: unknown[]) {
      try {
        prune(args[at]);
      } catch {
        // A frozen config: play it as given.
      }
      return Reflect.apply(target, thisArg, args) as unknown;
    },
  });
}

const wrappers: Partial<Record<(typeof PLAYER_GLOBALS)[number], (v: unknown) => unknown>> = {
  jwplayer: wrapJw,
  fluidPlayer: (v) => wrapArg(v, 1, pruneFluidOptions),
  kt_player: (v) => wrapArg(v, 4, pruneKtFlashvars),
};

const wrapped = new WeakSet<object>();
const wrapOnce = (name: (typeof PLAYER_GLOBALS)[number], v: unknown): unknown => {
  const out = wrappers[name]?.(v) ?? v;
  if (typeof out === 'function') wrapped.add(out);
  return out;
};

/**
 * A player script that declares `function kt_player() {}` replaces the setter below with a plain
 * writable value. It runs before the page's next script, so the player is wrapped again right after
 * each script loads, before the page calls it. On `document`: element load events stop short of
 * window.
 */
/** Player names that are only watched for: their presence wakes the layer. */
const wakeIfPresent = () => {
  const w = window as unknown as Record<string, unknown>;
  if (PLAYER_GLOBALS.some((name) => w[name] !== undefined)) wake();
};

document.addEventListener(
  'load',
  (e) => {
    if (!(e.target instanceof HTMLScriptElement)) return;
    const w = window as unknown as Record<string, unknown>;
    for (const name of PLAYER_GLOBALS) {
      const v = w[name];
      if (typeof v !== 'function' || wrapped.has(v) || !wrappers[name]) continue;
      try {
        w[name] = wrapOnce(name, v);
        wake();
      } catch {
        // Read-only: play it as given.
      }
    }
    wakeIfPresent();
  },
  true,
);
document.addEventListener('DOMContentLoaded', wakeIfPresent);
wakeIfPresent();

// Traps only for players whose call is pruned. A trap puts the name on window, and pages load
// hls.js or Video.js only when `'Hls' in window` is false: those names are never trapped.
for (const name of PLAYER_GLOBALS) {
  if (!wrappers[name]) continue;
  if (Object.getOwnPropertyDescriptor(window, name)) {
    wake();
    continue;
  }
  let value: unknown;
  try {
    Object.defineProperty(window, name, {
      configurable: true,
      enumerable: true,
      get: () => value,
      set(v: unknown) {
        value = wrapOnce(name, v);
        wake();
      },
    });
  } catch {
    // The page defined it first in a way that cannot be changed: leave it.
  }
}
