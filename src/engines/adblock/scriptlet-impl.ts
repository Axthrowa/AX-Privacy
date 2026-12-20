import { applyJsonEdit, parseJsonEdit, type JsonEdit } from './jsonpath.ts';
import { decoy } from '../popup/decoy.ts';
// Packaged uBO resources (GPL-3.0), for the `+js()` names that stand for them.
import GOOGLE_IMA from '../../../public/surrogates/google-ima.js?raw';
import FINGERPRINT2 from '../../../public/surrogates/fingerprint2.js?raw';

/**
 * Page-world implementations of the `+js()` rules the bundled lists use most.
 * Written against the behaviour uBO's scriptlets document; nothing here fetches or evaluates text
 * from a list: rule arguments only ever become patterns, property paths, fixed constants and plain
 * replacements (see `safeReplacement`).
 */

type Fn = (...args: unknown[]) => unknown;
type Owner = Record<string, unknown>;

const isObject = (v: unknown): v is object =>
  (typeof v === 'object' && v !== null) || typeof v === 'function';

/** `/re/flags` or a literal; empty matches everything, a leading `!` inverts. */
export function matcher(pattern = ''): (s: string) => boolean {
  const negate = pattern.startsWith('!');
  const p = negate ? pattern.slice(1) : pattern;
  if (p === '' || p === '*') return () => !negate;
  const m = /^\/(.+)\/([dgimsuvy]*)$/.exec(p);
  let test = (s: string) => s.includes(p);
  if (m) {
    try {
      const re = new RegExp(m[1] ?? '', (m[2] ?? '').replace(/[gy]/g, ''));
      test = (s) => re.test(s);
    } catch {
      return () => false;
    }
  }
  return (s) => test(s) !== negate;
}

/** Reaches `a.b.c`, waiting through setters for the parts the page has not created yet. */
function inheritedGetter(owner: Owner, prop: string): (() => unknown) | undefined {
  for (let p: unknown = Object.getPrototypeOf(owner); isObject(p); p = Object.getPrototypeOf(p)) {
    const desc = Object.getOwnPropertyDescriptor(p, prop);
    if (desc) return desc.get;
  }
  return undefined;
}

function onLeaf(owner: Owner, path: string, leaf: (owner: Owner, prop: string) => void): void {
  const dot = path.indexOf('.');
  if (dot < 0) {
    leaf(owner, path);
    return;
  }
  const head = path.slice(0, dot);
  const rest = path.slice(dot + 1);
  let value = owner[head];
  if (isObject(value)) {
    onLeaf(value as Owner, rest, leaf);
    return;
  }
  const desc = Object.getOwnPropertyDescriptor(owner, head);
  if (desc && !desc.configurable) return;
  const live = desc ? undefined : inheritedGetter(owner, head);
  if (live) {
    // A browser getter such as document.head is null early and fills in later; freezing it breaks pages.
    let trapped = false;
    Object.defineProperty(owner, head, {
      configurable: true,
      get() {
        const next: unknown = live.call(owner);
        if (!trapped && isObject(next)) {
          trapped = true;
          onLeaf(next as Owner, rest, leaf);
        }
        return next;
      },
    });
    return;
  }
  Object.defineProperty(owner, head, {
    configurable: true,
    get: () => value,
    set(next: unknown) {
      value = next;
      if (isObject(value)) onLeaf(value as Owner, rest, leaf);
    },
  });
}

const aborted = () => new ReferenceError('nexus');

function guardProp(path: string, shouldAbort: () => boolean, on: 'read' | 'write' | 'both'): void {
  onLeaf(window as unknown as Owner, path, (owner, prop) => {
    const desc = Object.getOwnPropertyDescriptor(owner, prop);
    if (desc && !desc.configurable) return;
    let value = owner[prop];
    Object.defineProperty(owner, prop, {
      configurable: true,
      get() {
        if (on !== 'write' && shouldAbort()) throw aborted();
        return desc?.get ? desc.get.call(owner) : value;
      },
      set(next: unknown) {
        if (on !== 'read' && shouldAbort()) throw aborted();
        if (desc?.set) desc.set.call(owner, next);
        else value = next;
      },
    });
  });
}

const CONSTANTS: Readonly<Record<string, () => unknown>> = {
  undefined: () => undefined,
  null: () => null,
  true: () => true,
  false: () => false,
  yes: () => true,
  no: () => false,
  '': () => '',
  "''": () => '',
  noopFunc: () => () => undefined,
  trueFunc: () => () => true,
  falseFunc: () => () => false,
  throwFunc: () => () => {
    throw aborted();
  },
  noopPromiseResolve: () => () => Promise.resolve(),
  noopPromiseReject: () => () => Promise.reject(aborted()),
  emptyObj: () => ({}),
  '{}': () => ({}),
  emptyArr: () => [],
  '[]': () => [],
  NaN: () => NaN,
};

export function constant(raw = ''): { ok: boolean; value?: unknown } {
  if (Object.hasOwn(CONSTANTS, raw)) return { ok: true, value: CONSTANTS[raw]?.() };
  if (/^-?\d+(\.\d+)?$/.test(raw) && Math.abs(Number(raw)) <= 0x7fff) {
    return { ok: true, value: Number(raw) };
  }
  if (/^(['"]).*\1$/.test(raw)) return { ok: true, value: raw.slice(1, -1) };
  return { ok: false };
}

const originals = new WeakMap<object, object>();
let toStringHidden = false;

/** Proxies keep name and length; this makes `toString()` answer for the original as well. */
function hideToString(): void {
  if (toStringHidden) return;
  toStringHidden = true;
  const native = Function.prototype.toString;
  const proxy = new Proxy(native, {
    apply: (target, self: object, args: []) => {
      const original = originals.get(self);
      // Back through the current toString, so yt-ads' own disguise unwraps its layer as well.
      if (original) return Reflect.apply(Function.prototype.toString, original, args) as string;
      return Reflect.apply(target, self, args);
    },
  });
  originals.set(proxy, native);
  Function.prototype.toString = proxy;
}

/** Wraps a native so that page checks still see the original. */
function wrap(
  owner: object,
  prop: string,
  apply: (native: Fn, self: unknown, args: unknown[]) => unknown,
): void {
  const native = (owner as Owner)[prop] as Fn | undefined;
  if (typeof native !== 'function') return;
  hideToString();
  const proxy = new Proxy(native, {
    apply: (target, self, args: unknown[]) => apply(target, self, args),
  });
  originals.set(proxy, native);
  (owner as Owner)[prop] = proxy;
}

const callbackText = (cb: unknown) => (typeof cb === 'function' ? cb.toString() : String(cb));

/** `no-setTimeout-if` and friends: the callback is emptied, the timer itself still runs. */
function defuseTimer(prop: 'setTimeout' | 'setInterval', needle = '', delay = ''): void {
  const hit = matcher(needle);
  const negate = delay.startsWith('!');
  const want = parseInt(negate ? delay.slice(1) : delay, 10);
  wrap(window, prop, (native, self, args) => {
    const delayOk = Number.isNaN(want) || (Number(args[1] ?? 0) === want) !== negate;
    if (delayOk && hit(callbackText(args[0]))) args[0] = () => undefined;
    return Reflect.apply(native, self, args);
  });
}

function boostTimer(prop: 'setTimeout' | 'setInterval', needle = '', delay = '', boost = ''): void {
  const hit = matcher(needle);
  const parsed = parseInt(delay, 10);
  const wanted = Number.isNaN(parsed) ? 1000 : parsed;
  const b = parseFloat(boost);
  const factor = b >= 0.001 && b <= 50 ? b : 0.05;
  wrap(window, prop, (native, self, args) => {
    if ((delay === '*' || Number(args[1]) === wanted) && hit(callbackText(args[0]))) {
      args[1] = Number(args[1] ?? 0) * factor;
    }
    return Reflect.apply(native, self, args);
  });
}

/** `url:/ads/ method:POST`, or a bare pattern against the URL. */
export function requestMatcher(raw = ''): (props: Record<string, string>) => boolean {
  if (raw === '' || raw === '*') return () => true;
  const tests: [string, (s: string) => boolean][] = [];
  for (const part of raw.split(/\s+/)) {
    const m = /^(\w+):(.*)$/.exec(part);
    tests.push(m ? [m[1] ?? 'url', matcher(m[2])] : ['url', matcher(part)]);
  }
  return (props) => tests.every(([k, t]) => t(props[k] ?? ''));
}

function requestProps(input: unknown, init?: RequestInit): Record<string, string> {
  const req = input instanceof Request ? input : null;
  const out: Record<string, string> = {
    url: req ? req.url : String(input),
    method: init?.method ?? req?.method ?? 'GET',
  };
  if (typeof init?.body === 'string') out.body = init.body;
  return out;
}

function noFetchIf(pattern = '', body = ''): void {
  const hit = requestMatcher(pattern);
  const text = body === 'emptyObj' ? '{}' : body === 'emptyArr' ? '[]' : '';
  wrap(window, 'fetch', (native, self, args) =>
    hit(requestProps(args[0], args[1] as RequestInit | undefined))
      ? Promise.resolve(new Response(text, { status: 200 }))
      : Reflect.apply(native, self, args),
  );
}

function noXhrIf(pattern = ''): void {
  const hit = requestMatcher(pattern);
  const blocked = new WeakSet<XMLHttpRequest>();
  wrap(XMLHttpRequest.prototype, 'open', (native, self, args) => {
    const xhr = self as XMLHttpRequest;
    if (hit({ method: String(args[0]), url: String(args[1]) })) blocked.add(xhr);
    else blocked.delete(xhr);
    return Reflect.apply(native, self, args);
  });
  wrap(XMLHttpRequest.prototype, 'send', (native, self, args) => {
    const xhr = self as XMLHttpRequest;
    if (!blocked.has(xhr)) return Reflect.apply(native, self, args);
    for (const [k, value] of [
      ['readyState', 4],
      ['status', 200],
      ['statusText', 'OK'],
      ['response', ''],
      ['responseText', ''],
    ] as const) {
      Object.defineProperty(xhr, k, { configurable: true, value });
    }
    setTimeout(() => {
      for (const t of ['readystatechange', 'load', 'loadend']) xhr.dispatchEvent(new Event(t));
    });
    return undefined;
  });
}

/** Runs `apply` on existing and new nodes until the page has loaded, or for good with `stay`. */
function watchDom(apply: (nodes: Node[] | null) => void, stay = false): void {
  apply(null);
  const observer = new MutationObserver((records) => {
    apply(records.flatMap((r) => [...r.addedNodes]));
  });
  observer.observe(document, { childList: true, subtree: true });
  if (!stay) {
    addEventListener(
      'load',
      () => {
        apply(null);
        observer.disconnect();
      },
      { once: true },
    );
  }
}

/**
 * Pages enforcing Trusted Types refuse plain text on script nodes. A page's CSP may also refuse this
 * policy; an edit that cannot happen must stay silent, or the rule itself would raise page errors.
 */
function scriptTextSetter(): (el: Element, text: string) => void {
  let policy: { createScript(s: string): unknown } | undefined;
  try {
    policy = (
      self as unknown as {
        trustedTypes?: {
          createPolicy(n: string, p: { createScript(s: string): string }): typeof policy;
        };
      }
    ).trustedTypes?.createPolicy('nexus-node-text', { createScript: (s) => s });
  } catch {
    policy = undefined;
  }
  return (el, text) => {
    try {
      const value = el instanceof HTMLScriptElement && policy ? policy.createScript(text) : text;
      el.textContent = value as string;
    } catch {
      if (text === '') el.remove();
    }
  };
}

/** With no `replacement`, the whole text of a matching node goes: that is what `rmnt` means. */
function replaceNodeText(nodeName = '', pattern = '', replacement?: string): void {
  const tag = nodeName.toUpperCase();
  const hit = matcher(pattern);
  const m = /^\/(.+)\/([dimsuv]*)$/.exec(pattern);
  const setText = scriptTextSetter();
  // Each node once: a replacement that still matches would otherwise retrigger the observer forever.
  const done = new WeakSet<Element>();
  const edit = (el: Element) => {
    const text = el.textContent ?? '';
    if (done.has(el) || !hit(text)) return;
    done.add(el);
    if (replacement === undefined) {
      setText(el, '');
      return;
    }
    setText(
      el,
      m
        ? text.replace(new RegExp(m[1] ?? '', `g${m[2] ?? ''}`), replacement)
        : text.replaceAll(pattern, replacement),
    );
  };
  watchDom((nodes) => {
    if (nodes === null) {
      for (const el of document.querySelectorAll(nodeName)) edit(el);
      return;
    }
    for (const n of nodes) {
      if (n instanceof Element && n.nodeName === tag) edit(n);
      else if (n instanceof Text && n.parentElement?.nodeName === tag) edit(n.parentElement);
    }
  });
}

function strip(
  tokens: string,
  selector: string,
  behavior: string,
  remove: (el: Element, token: string) => void,
  near: (t: string) => string,
): void {
  const list = tokens.split(/\s*\|\s*/).filter(Boolean);
  if (list.length === 0) return;
  const query = selector || list.map(near).join(',');
  let queued = false;
  const run = () => {
    queued = false;
    for (const el of document.querySelectorAll(query)) for (const t of list) remove(el, t);
  };
  // Attribute and class edits batch per frame: these pages often mutate the DOM constantly.
  watchDom(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  }, behavior.includes('stay'));
}

/** Paths like `a.b`, `a.[].b`, `a.*.b`, as json-prune writes them. */
export function pruneJson(
  root: unknown,
  paths: readonly string[],
  required: readonly string[] = [],
): boolean {
  const walk = (o: unknown, parts: readonly string[], act: (p: Owner, k: string) => void): void => {
    if (!isObject(o) || parts.length === 0) return;
    const [head = '', ...rest] = parts;
    const obj = o as Owner;
    const all = head === '[]' || head === '[-]' || head === '*';
    const keys = all ? Object.keys(obj) : head in obj ? [head] : [];
    for (const k of keys) {
      if (rest.length === 0) act(obj, k);
      else walk(obj[k], rest, act);
    }
  };
  for (const r of required) {
    let seen = false;
    walk(root, r.split('.'), () => {
      seen = true;
    });
    if (!seen) return false;
  }
  let changed = false;
  for (const p of paths) {
    walk(root, p.split('.'), (obj, k) => {
      changed = Reflect.deleteProperty(obj, k) || changed;
    });
  }
  return changed;
}

const words = (s = '') => s.split(/\s+/).filter(Boolean);

/** Response body of an XHR as the page would read it, after `edit`. */
function filterXhrText(
  hit: (props: Record<string, string>) => boolean,
  edit: (text: string) => string,
): void {
  const urls = new WeakMap<XMLHttpRequest, Record<string, string>>();
  wrap(XMLHttpRequest.prototype, 'open', (native, self, args) => {
    urls.set(self as XMLHttpRequest, { method: String(args[0]), url: String(args[1]) });
    return Reflect.apply(native, self, args);
  });
  for (const prop of ['response', 'responseText'] as const) {
    const desc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, prop);
    if (!desc?.get) continue;
    const get = desc.get;
    Object.defineProperty(XMLHttpRequest.prototype, prop, {
      configurable: true,
      enumerable: desc.enumerable,
      get(this: XMLHttpRequest) {
        const value: unknown = get.call(this);
        const props = urls.get(this);
        if (typeof value !== 'string' || !props || !hit(props)) return value;
        try {
          return edit(value);
        } catch {
          return value;
        }
      },
    });
  }
}

/** `/re/flags` replaces every match (with `g`) or the first; a literal replaces every copy. */
export function textReplacer(pattern = '', replacement = ''): ((text: string) => string) | null {
  if (!pattern) return null;
  const m = /^\/(.+)\/([dgimsuvy]*)$/.exec(pattern);
  if (!m) return (text) => text.replaceAll(pattern, replacement);
  try {
    const re = new RegExp(m[1] ?? '', m[2] ?? '');
    return (text) => text.replace(re, replacement);
  } catch {
    return null;
  }
}

/** `trusted-replace-fetch-response`: edits the body text of matching fetches (ad entries, VAST). */
function replaceFetchResponse(pattern = '', replacement = '', url = ''): void {
  const edit = textReplacer(pattern, replacement);
  if (edit) editFetchText(requestMatcher(url), edit);
}

/** Drops ad segments from HLS playlists: a matching line goes with the `#EXTINF` before it. */
export function m3uPruner(pattern = ''): ((text: string) => string) | null {
  if (!pattern) return null;
  const re = /^\/(.+)\/([dgimsuvy]*)$/.exec(pattern);
  // A pattern that spans lines removes its whole match instead.
  if (re && (re[1] ?? '').includes('\\n')) {
    try {
      const whole = new RegExp(re[1] ?? '', `${(re[2] ?? '').replace('g', '')}g`);
      return (text) => text.replace(whole, '');
    } catch {
      return null;
    }
  }
  const hit = matcher(pattern);
  return (text) => {
    const lines = text.split('\n');
    const out: string[] = [];
    for (const line of lines) {
      if (line.startsWith('#') || !hit(line)) {
        out.push(line);
        continue;
      }
      if (out.at(-1)?.startsWith('#EXTINF')) out.pop();
    }
    return out.join('\n');
  };
}

function m3uPrune(pattern = '', url = ''): void {
  const edit = m3uPruner(pattern);
  if (!edit) return;
  const hit = requestMatcher(url);
  // Only playlists: the body of every other matching request stays untouched.
  const playlist = (text: string) => (text.startsWith('#EXTM3U') ? edit(text) : text);
  editFetchText(hit, playlist);
  filterXhrText(hit, playlist);
}

/** `a.b.c` from the page's globals: the object holding `c`, and `c`. */
function ownerOf(path: string, root: unknown = globalThis): [Owner, string] | null {
  const parts = path.split('.');
  const prop = parts.pop();
  let owner: unknown = root;
  for (const part of parts) owner = isObject(owner) ? (owner as Owner)[part] : undefined;
  return prop && isObject(owner) ? [owner as Owner, prop] : null;
}

/** Rewrites what a page function returns, e.g. the JSON a player sends to ask for ads. */
function replaceOutboundText(path = '', pattern = '', replacement = '', ...rest: string[]): void {
  const edit = textReplacer(pattern, replacement);
  const target = ownerOf(path);
  if (!edit || !target) return;
  const at = rest.indexOf('condition');
  const when = at >= 0 ? matcher(rest[at + 1]) : () => true;
  wrap(target[0], target[1], (native, self, args) => {
    const out: unknown = Reflect.apply(native, self, args);
    return typeof out === 'string' && when(out) ? edit(out) : out;
  });
}

/**
 * Pages take a pristine copy of a hooked function from a fresh iframe. After `insert` (a DOM
 * method) adds a frame, its copy of `shared` is replaced with this window's.
 */
function preventDomBypass(insert = '', shared = ''): void {
  const method = ownerOf(insert);
  if (!method || !shared) return;
  // A prototype cannot be reassigned; the constructor that owns it can.
  const path = shared.endsWith('.prototype') ? shared.slice(0, -'.prototype'.length) : shared;
  const mine = ownerOf(path);
  if (!mine) return;
  const share = (frame: HTMLIFrameElement) => {
    try {
      const theirs = frame.contentWindow && ownerOf(path, frame.contentWindow);
      if (theirs) theirs[0][theirs[1]] = mine[0][mine[1]];
    } catch {
      // Cross-origin frame: it cannot reach this window's functions either.
    }
  };
  wrap(method[0], method[1], (native, self, args) => {
    const out: unknown = Reflect.apply(native, self, args);
    for (const node of args) {
      if (node instanceof HTMLIFrameElement) share(node);
      else if (node instanceof Element) node.querySelectorAll('iframe').forEach(share);
    }
    return out;
  });
}

function editFetchText(
  hit: (props: Record<string, string>) => boolean,
  edit: (text: string) => string,
): void {
  wrap(window, 'fetch', (native, self, args) => {
    const out = Reflect.apply(native, self, args) as Promise<Response>;
    if (!hit(requestProps(args[0], args[1] as RequestInit | undefined))) return out;
    return out.then(async (res) => {
      try {
        const text = await res.clone().text();
        const next = edit(text);
        return next === text ? res : new Response(next, res);
      } catch {
        return res;
      }
    });
  });
}

/** Plain `json-edit` rules may only delete; assigning values needs the trusted variant. */
function jsonEditFor(query: string, trusted: boolean): JsonEdit | null {
  const edit = parseJsonEdit(query);
  return edit && (trusted || edit.action === 'delete') ? edit : null;
}

/** `json-edit`: data pages parse with JSON.parse or Response.json. `matches` tests the JSON text. */
function jsonEdit(trusted: boolean) {
  return (query = '', ...rest: string[]): void => {
    const edit = jsonEditFor(query, trusted);
    if (!edit) return;
    const at = rest.indexOf('matches');
    const text = at >= 0 ? matcher(rest[at + 1]) : null;
    wrap(JSON, 'parse', (native, self, args) => {
      const v: unknown = Reflect.apply(native, self, args);
      if (!text || text(String(args[0]))) applyJsonEdit(v, edit);
      return v;
    });
    if (text) return;
    wrap(Response.prototype, 'json', (native, self, args) =>
      (Reflect.apply(native, self, args) as Promise<unknown>).then((v) => {
        applyJsonEdit(v, edit);
        return v;
      }),
    );
  };
}

function jsonEditFetch(trusted: boolean) {
  return (query = '', ...rest: string[]): void => {
    const edit = jsonEditFor(query, trusted);
    if (!edit) return;
    const hit = propsAfter(rest);
    wrap(window, 'fetch', (native, self, args) => {
      const out = Reflect.apply(native, self, args) as Promise<Response>;
      if (!hit(requestProps(args[0], args[1] as RequestInit | undefined))) return out;
      return out.then(async (res) => {
        try {
          const data: unknown = await res.clone().json();
          return applyJsonEdit(data, edit) ? new Response(JSON.stringify(data), res) : res;
        } catch {
          return res;
        }
      });
    });
  };
}

function jsonEditXhr(trusted: boolean) {
  return (query = '', ...rest: string[]): void => {
    const edit = jsonEditFor(query, trusted);
    if (!edit) return;
    filterXhrText(propsAfter(rest), (body) => {
      const data: unknown = JSON.parse(body);
      return applyJsonEdit(data, edit) ? JSON.stringify(data) : body;
    });
  };
}

function propsAfter(rest: readonly string[]): (props: Record<string, string>) => boolean {
  const at = rest.indexOf('propsToMatch');
  return requestMatcher(at >= 0 ? rest[at + 1] : '');
}

function jsonPruneXhr(paths = '', required = '', ...rest: string[]): void {
  const list = words(paths);
  if (list.length === 0) return;
  const need = words(required);
  filterXhrText(propsAfter(rest), (text) => {
    const data: unknown = JSON.parse(text);
    pruneJson(data, list, need);
    return JSON.stringify(data);
  });
}

/** Removes matching nodes from an XML response: ad periods in video manifests and VAST files. */
function xmlPrune(selector = '', needle = '', url = ''): void {
  if (!selector) return;
  const urlHit = matcher(url);
  const textHit = matcher(needle);
  const xpath = /^xpath\((.+)\)$/.exec(selector)?.[1];
  const prune = (text: string): string => {
    if (!text.trimStart().startsWith('<') || !textHit(text)) return text;
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.querySelector('parsererror')) return text;
    let nodes: Node[];
    if (xpath) {
      const found = doc.evaluate(xpath, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      nodes = Array.from({ length: found.snapshotLength }, (_, i) => found.snapshotItem(i)).filter(
        (n): n is Node => n !== null,
      );
    } else {
      nodes = [...doc.querySelectorAll(selector)];
    }
    if (nodes.length === 0) return text;
    for (const n of nodes) {
      if (n instanceof Attr) n.ownerElement?.removeAttributeNode(n);
      else n.parentNode?.removeChild(n);
    }
    return new XMLSerializer().serializeToString(doc);
  };
  filterXhrText((props) => urlHit(props.url ?? ''), prune);
  wrap(Response.prototype, 'text', (native, self, args) =>
    (Reflect.apply(native, self, args) as Promise<string>).then((text) =>
      urlHit((self as Response).url) ? prune(text) : text,
    ),
  );
}

/** A link's `href` replaced by the real target it already carries in its text, a parameter or an attribute. */
function hrefSanitizer(selector = '', source = 'text'): void {
  if (!selector) return;
  let queued = false;
  const targetOf = (a: HTMLAnchorElement): string | null => {
    if (source === 'text') return a.textContent?.trim() ?? null;
    if (source.startsWith('?')) return new URL(a.href).searchParams.get(source.slice(1));
    if (source.startsWith('[')) return a.getAttribute(source.slice(1, -1));
    return null;
  };
  const run = () => {
    queued = false;
    for (const a of document.querySelectorAll(selector)) {
      if (!(a instanceof HTMLAnchorElement)) continue;
      try {
        const target = new URL(targetOf(a) ?? '');
        if (/^https?:$/.test(target.protocol)) a.href = target.href;
      } catch {
        // Not a URL: leave the link as the page made it.
      }
    }
  };
  watchDom(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  });
}

function removeCookies(needle = ''): void {
  const hit = matcher(needle);
  const run = () => {
    const labels = location.hostname.split('.');
    for (const part of document.cookie.split(';')) {
      const name = part.split('=')[0]?.trim() ?? '';
      if (!name || !hit(name)) continue;
      for (let i = 0; i < labels.length - 1; i++) {
        const domain = labels.slice(i).join('.');
        document.cookie = `${name}=; max-age=0; path=/; domain=${domain}`;
      }
      document.cookie = `${name}=; max-age=0; path=/`;
    }
  };
  run();
  addEventListener('load', run, { once: true });
  addEventListener('beforeunload', run);
}

/** The anti-adblock libraries' API, reporting that nothing is blocked. */
function fakeDetector(...names: string[]): void {
  class Detector {
    check() {
      return true;
    }
    clearEvent() {
      return this;
    }
    emitEvent() {
      return this;
    }
    on(detected: boolean, fn: () => void) {
      if (!detected) fn();
      return this;
    }
    onDetected() {
      return this;
    }
    onNotDetected(fn: () => void) {
      if (typeof fn === 'function') fn();
      return this;
    }
    setOption() {
      return this;
    }
  }
  const page = window as unknown as Owner;
  for (const name of names) {
    page[name] = /^[A-Z]/.test(name) ? Detector : new Detector();
  }
}

/** Value text with uBO's time placeholders; never more than one cookie or storage value. */
function literalValue(value: string): string {
  if (value === '$now$') return String(Date.now());
  if (value === '$currentDate$') return new Date().toUTCString();
  if (value === '$currentISODate$') return new Date().toISOString();
  return value.replace(/^(['"])(.*)\1$/, '$2');
}

function setAttr(selector = '', attr = '', value = ''): void {
  // Event handlers and URLs are how an attribute becomes code or a request.
  if (!selector || !/^[\w-]+$/.test(attr) || /^(on|src|href|srcdoc|action)/i.test(attr)) return;
  if (!/^[\w\s.:-]*$/.test(value)) return;
  watchDom(() => {
    for (const el of document.querySelectorAll(selector)) el.setAttribute(attr, value);
  }, true);
}

/** Replaces one argument of a method with a fixed constant, optionally only when it matches. */
function replaceArgument(path = '', position = '0', raw = '', ...rest: string[]): void {
  const c = constant(raw);
  const index = Number(position);
  if (!c.ok || !Number.isInteger(index)) return;
  const at = rest.indexOf('condition');
  const hit = matcher(at >= 0 ? rest[at + 1] : '');
  const dot = path.lastIndexOf('.');
  const ownerPath = path.slice(0, dot);
  const method = path.slice(dot + 1);
  if (dot < 0 || !method) return;
  const owner = ownerPath
    .split('.')
    .reduce<unknown>((o, key) => (isObject(o) ? (o as Owner)[key] : undefined), window);
  if (!isObject(owner)) return;
  wrap(owner, method, (native, self, args) => {
    if (index < args.length && hit(String(args[index]))) args[index] = c.value;
    return Reflect.apply(native, self, args);
  });
}

const COOKIE_VALUE =
  /^(?:\d{1,5}|true|false|yes|no|y|n|on|off|ok|okay|accept(?:ed)?|allow(?:ed)?|den(?:y|ied)|reject(?:ed)?|necessary|required|essential|dismiss(?:ed)?|hidden?|closed?|done|disabled?|enabled?|t|f)$/i;
const STORAGE_VALUE =
  /^(?:undefined|null|true|false|yes|no|on|off|\d{1,5}|accepted|rejected|emptyObj|emptyArr|)$/;

function setStorage(store: Storage, key = '', value = ''): void {
  if (!key) return;
  if (value === '$remove$') {
    store.removeItem(key);
  } else if (STORAGE_VALUE.test(value)) {
    const text = value === 'emptyObj' ? '{}' : value === 'emptyArr' ? '[]' : value;
    if (store.getItem(key) !== text) store.setItem(key, text);
  }
}

/** `trusted-set` also takes JSON, optionally as `{"value": ...}`. It stays data: parsed, never run. */
function jsonConstant(raw = ''): { ok: boolean; value?: unknown } {
  const plain = constant(raw);
  if (plain.ok) return plain;
  try {
    const parsed: unknown = JSON.parse(raw);
    const wrapped = isObject(parsed) && 'value' in parsed;
    return { ok: true, value: wrapped ? (parsed as { value: unknown }).value : parsed };
  } catch {
    return { ok: false };
  }
}

function setConstant(path: string, c: { ok: boolean; value?: unknown }): void {
  if (!c.ok) return;
  onLeaf(window as unknown as Owner, path, (owner, prop) => {
    const desc = Object.getOwnPropertyDescriptor(owner, prop);
    if (desc && !desc.configurable) return;
    Object.defineProperty(owner, prop, {
      configurable: true,
      // New ones stay out of `for…in`: rules also set them on Object.prototype.
      enumerable: desc?.enumerable ?? false,
      get: () => c.value,
      set() {
        // The page's own assignment must not undo the rule.
      },
    });
  });
}

const hasCookie = (key: string) => document.cookie.split('; ').some((c) => c.startsWith(key));

/** Sets a consent or "seen it" cookie; true when it was not there and now is. */
function setCookie(name = '', value = '', path = '/'): boolean {
  if (!name || !COOKIE_VALUE.test(value)) return false;
  const key = `${encodeURIComponent(name)}=`;
  if (hasCookie(key)) return false;
  const scope = path === 'none' ? '' : `; path=${path === '' ? '/' : path}`;
  document.cookie = `${key}${value}${scope}; max-age=31536000; SameSite=Lax`;
  return hasCookie(key);
}

function trustedSetCookie(name = '', value = ''): boolean {
  if (!name || /[;\r\n]/.test(name)) return false;
  const text = literalValue(value);
  if (/[;\r\n]/.test(text)) return false;
  const key = `${encodeURIComponent(name)}=`;
  const before = hasCookie(key);
  document.cookie = `${key}${encodeURIComponent(text)}; path=/; max-age=31536000; SameSite=Lax`;
  return !before && hasCookie(key);
}

/**
 * The page read the cookie before this ran, so it only counts after a reload. A cookie that is
 * already there, or that the browser refused, never reloads: no loop.
 */
const reloadIf = (changed: boolean) => {
  if (changed) location.reload();
};

/** Anti-adblock checks read the computed style of a bait element; report what it expects. */
function spoofCss(selector = '', ...pairs: string[]): void {
  if (!selector || pairs.length < 2) return;
  const spoofed = new Map<string, string>();
  for (let i = 0; i + 1 < pairs.length; i += 2)
    spoofed.set(pairs[i] as string, pairs[i + 1] as string);
  const camel = (p: string) => p.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  for (const [p, v] of [...spoofed]) spoofed.set(camel(p), v);
  wrap(window, 'getComputedStyle', (native, self, args) => {
    const style = native.apply(self, args) as CSSStyleDeclaration;
    const el = args[0];
    if (!(el instanceof Element) || !el.matches(selector)) return style;
    return new Proxy(style, {
      get(target, prop) {
        if (typeof prop === 'string' && spoofed.has(prop)) return spoofed.get(prop);
        if (prop === 'getPropertyValue') {
          return (name: string) => spoofed.get(name) ?? target.getPropertyValue(name);
        }
        const value: unknown = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  });
}

/**
 * One argument of `trusted-suppress-native-method`'s signature: a JSON string or number matches
 * that value, a JSON object matches an argument with those properties, `/re/` or text tests the
 * argument as text. Pieces are separated by `|`, one per argument.
 */
export function argMatcher(piece: string): (arg: unknown) => boolean {
  const p = piece.trim();
  if (p === '' || p === '*') return () => true;
  if (/^["{[\d-]/.test(p)) {
    try {
      const want: unknown = JSON.parse(p);
      if (isObject(want)) {
        return (arg) =>
          isObject(arg) && Object.entries(want).every(([k, v]) => (arg as Owner)[k] === v);
      }
      return (arg) => arg === want || String(arg) === String(want);
    } catch {
      // Not JSON after all: read it as text below.
    }
  }
  const hit = matcher(p);
  return (arg) => hit(String(arg));
}

/** `inlineScript` in a stack pattern means the page's own inline code. */
const stackHit = (pattern = '') =>
  pattern === 'inlineScript'
    ? () => (new Error().stack ?? '').includes(location.href)
    : pattern
      ? (
          (m) => () =>
            m(new Error().stack ?? '')
        )(matcher(pattern))
      : () => true;

function suppressNativeMethod(path = '', signature = '', how = 'abort', stack = ''): void {
  const target = ownerOf(path);
  if (!target) return;
  const pieces = signature.split('|').map(argMatcher);
  const fromStack = stackHit(stack);
  wrap(target[0], target[1], (native, self, args) => {
    if (pieces.every((m, i) => m(args[i])) && fromStack()) {
      if (how === 'abort') throw new ReferenceError(path);
      return undefined;
    }
    return Reflect.apply(native, self, args);
  });
}

/** Markup from a list, with everything that could run removed: scripts, frames, on* handlers. */
export function inertHtml(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  // Parsed in an inert template; nothing in it loads or runs while it is cleaned.
  const doc = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  for (const el of doc.body.querySelectorAll(
    'script, iframe, frame, object, embed, link, meta, base',
  )) {
    el.remove();
  }
  for (const el of doc.body.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || /^\s*(javascript|data):/i.test(a.value))
        el.removeAttribute(a.name);
    }
  }
  tpl.content.append(...doc.body.childNodes);
  return tpl.content;
}

function createHtml(selector = '', html = '', duration = ''): void {
  if (!selector || !html) return;
  const ms = Number(duration);
  const put = () => {
    const parent = document.querySelector(selector);
    if (!parent) return false;
    const nodes = [...inertHtml(html).childNodes];
    parent.append(...nodes);
    if (ms > 0) setTimeout(() => nodes.forEach((n) => n.parentNode?.removeChild(n)), ms);
    return true;
  };
  if (put()) return;
  const observer = new MutationObserver(() => {
    if (put()) observer.disconnect();
  });
  observer.observe(document, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 10_000);
}

/** `extraMatch` tokens: `cookie:name`, `localStorageItem:key`, or a plain text pattern on the URL. */
function extraMatches(spec = ''): boolean {
  return spec
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .every((t) => {
      const [kind = '', ...rest] = t.split(':');
      const value = rest.join(':');
      if (kind === 'cookie')
        return document.cookie.split(';').some((c) => matcher(value)(c.trim().split('=')[0] ?? ''));
      if (kind === 'localStorageItem') {
        try {
          return localStorage.getItem(value) !== null;
        } catch {
          return false;
        }
      }
      return matcher(t)(location.href);
    });
}

/** Clicks each selector in turn as it appears (cookie walls, "continue" buttons), within 10 s. */
function clickElement(selectors = '', extraMatch = '', delay = ''): void {
  const queue = selectors
    .split(/\s*,\s*(?![^[]*\])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!queue.length || !extraMatches(extraMatch)) return;
  const wait = Math.min(Math.max(Number(delay) || 0, 0), 10_000);
  const deadline = Date.now() + 10_000;
  const step = () => {
    const sel = queue[0];
    if (!sel || Date.now() > deadline) return;
    let el: Element | null;
    try {
      el = document.querySelector(sel);
    } catch {
      queue.length = 0;
      return;
    }
    if (el instanceof HTMLElement) {
      el.click();
      queue.shift();
      setTimeout(step, wait || 50);
      return;
    }
    setTimeout(step, 200);
  };
  setTimeout(step, wait);
}

/** Edits (or prunes) an object a page function receives, e.g. the request JSON.stringify writes. */
/**
 * Edits the argument a page passes to `path` (JSON.stringify, say) on a copy, and passes the copy
 * only when the edit changed it. A copy loses what JSON relies on (a class's `toJSON`, getters), so
 * every other call must get the page's own object: these rules sit on calls a page makes all the
 * time.
 */
function inbound(path = '', position = '0', edit: (arg: unknown) => boolean): void {
  const target = ownerOf(path);
  const index = Number(position);
  if (!target || !Number.isInteger(index) || index < 0) return;
  // Request bodies are plain objects; a class instance is the page's own state, and not cloning it
  // keeps these rules cheap on pages that serialize all the time.
  const plain = (v: unknown) => {
    const proto: unknown = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null || Array.isArray(v);
  };
  wrap(target[0], target[1], (native, self, args) => {
    if (isObject(args[index]) && plain(args[index])) {
      try {
        // A copy: the page's own object stays as it was.
        const copy = structuredClone(args[index]);
        if (edit(copy)) args[index] = copy;
      } catch {
        // Functions and other uncloneable values are passed through untouched.
      }
    }
    return Reflect.apply(native, self, args);
  });
}

/** Element methods (link clicks, frame removal) called on elements matching `selector`. */
function overrideElementMethod(path = '', selector = '', override = ''): void {
  const target = ownerOf(path);
  if (!target || !selector) return;
  wrap(target[0], target[1], (native, self, args) => {
    let hit: boolean;
    try {
      hit = self instanceof Element && self.matches(selector);
    } catch {
      hit = false;
    }
    if (!hit) return Reflect.apply(native, self, args);
    if (override === 'throw') throw new Error(path);
    return undefined;
  });
}

/** Watches `a.b.c` being set and edits the value on the way in. */
function editOnSetter(path = '', query = '', trusted = false): void {
  const edit = jsonEditFor(query, trusted);
  const target = ownerOf(path);
  if (!edit || !target) return;
  const [owner, prop] = target;
  const desc = Object.getOwnPropertyDescriptor(owner, prop);
  if (desc && !desc.configurable) return;
  let value: unknown = owner[prop];
  Object.defineProperty(owner, prop, {
    configurable: true,
    enumerable: true,
    get: () => value,
    set(v: unknown) {
      if (isObject(v)) applyJsonEdit(v, edit);
      value = v;
    },
  });
}

function jsonlEditXhr(trusted: boolean) {
  return (query = '', ...rest: string[]): void => {
    const edit = jsonEditFor(query, trusted);
    if (!edit) return;
    filterXhrText(propsAfter(rest), (body) =>
      body
        .split('\n')
        .map((line) => {
          if (!line.trim()) return line;
          try {
            const data: unknown = JSON.parse(line);
            return applyJsonEdit(data, edit) ? JSON.stringify(data) : line;
          } catch {
            return line;
          }
        })
        .join('\n'),
    );
  };
}

/** Edits the JSON body a page sends with fetch. */
function jsonEditFetchRequest(trusted: boolean) {
  return (query = '', ...rest: string[]): void => {
    const edit = jsonEditFor(query, trusted);
    if (!edit) return;
    const hit = propsAfter(rest);
    wrap(window, 'fetch', (native, self, args) => {
      const init = args[1] as RequestInit | undefined;
      if (init && typeof init.body === 'string' && hit(requestProps(args[0], init))) {
        try {
          const data: unknown = JSON.parse(init.body);
          if (applyJsonEdit(data, edit)) args[1] = { ...init, body: JSON.stringify(data) };
        } catch {
          // Not JSON: sent as it was.
        }
      }
      return Reflect.apply(native, self, args);
    });
  };
}

/** Clipboard writes a page makes without asking, e.g. "press Win+R and paste" scams. */
function preventClipboardWrite(pattern = ''): void {
  const hit = matcher(pattern);
  const clip = (globalThis as { Clipboard?: { prototype: object } }).Clipboard?.prototype;
  if (clip) {
    wrap(clip, 'writeText', (native, self, args) =>
      hit(String(args[0])) ? Promise.resolve() : Reflect.apply(native, self, args),
    );
  }
  wrap(DataTransfer.prototype, 'setData', (native, self, args) =>
    hit(String(args[1])) ? undefined : Reflect.apply(native, self, args),
  );
}

/** Packaged surrogate code, run in the page the same way a redirect would have loaded it. */
function runSurrogate(code: string): void {
  const el = document.createElement('script');
  scriptTextSetter()(el, code);
  (document.head ?? document.documentElement).append(el);
  el.remove();
}

export const SCRIPTLETS: Readonly<Record<string, (...args: string[]) => void>> = {
  'trusted-suppress-native-method': suppressNativeMethod,
  'trusted-create-html': createHtml,
  'trusted-click-element': clickElement,
  'trusted-edit-inbound-object'(path = '', position = '0', query = '') {
    const edit = jsonEditFor(query, true);
    if (edit) inbound(path, position, (arg) => applyJsonEdit(arg, edit));
  },
  'trusted-prune-inbound-object'(path = '', position = '0', paths = '', required = '') {
    const list = words(paths);
    if (list.length) inbound(path, position, (arg) => pruneJson(arg, list, words(required)));
  },
  'trusted-override-element-method': overrideElementMethod,
  'edit-object-on-setter': (path, query) => editOnSetter(path, query, false),
  'trusted-edit-object-on-setter': (path, query) => editOnSetter(path, query, true),
  'jsonl-edit-xhr-response': jsonlEditXhr(false),
  'trusted-jsonl-edit-xhr-response': jsonlEditXhr(true),
  'json-edit-fetch-request': jsonEditFetchRequest(false),
  'trusted-json-edit-fetch-request': jsonEditFetchRequest(true),
  'prevent-clipboard-write': preventClipboardWrite,
  'disable-newtab-links'() {
    document.addEventListener(
      'click',
      (e) => {
        const a = e.target instanceof Element ? e.target.closest('a[target]') : null;
        if (!a || a.getAttribute('target') === '_self') return;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  },
  'prevent-canvas'(type = '') {
    const hit = matcher(type);
    wrap(HTMLCanvasElement.prototype, 'getContext', (native, self, args) =>
      hit(String(args[0])) ? null : Reflect.apply(native, self, args),
    );
  },
  'prevent-dialog'(needle = '') {
    const hit = matcher(needle);
    for (const m of ['show', 'showModal'] as const) {
      wrap(HTMLDialogElement.prototype, m, (native, self, args) =>
        self instanceof HTMLDialogElement && hit(self.textContent ?? '')
          ? undefined
          : Reflect.apply(native, self, args),
      );
    }
  },
  'window-close-if'(needle = '') {
    // Pages that open themselves as a pop-up and close once done: only those addresses may close.
    if (matcher(needle)(location.href)) return;
    wrap(window, 'close', () => undefined);
  },
  'alert-buster'() {
    wrap(window, 'alert', () => undefined);
  },
  'prevent-navigation'(needle = '') {
    const hit = matcher(needle);
    const nav = (globalThis as { navigation?: EventTarget }).navigation;
    nav?.addEventListener('navigate', (e) => {
      const url = (e as Event & { destination?: { url?: string } }).destination?.url ?? '';
      if (hit(url) && (e as Event & { cancelable: boolean }).cancelable) e.preventDefault();
    });
  },
  'popads.net'() {
    for (const p of ['_pop', '_pao', 'PopAds', 'popns', '_popIn']) guardProp(p, () => true, 'both');
  },
  'google-ima': () => runSurrogate(GOOGLE_IMA),
  fingerprint2: () => runSurrogate(FINGERPRINT2),
  aopr: (path = '') => guardProp(path, () => true, 'read'),
  aopw: (path = '') => guardProp(path, () => true, 'write'),
  acs(path = '', needle = '') {
    const hit = matcher(needle);
    const own = document.currentScript;
    guardProp(
      path,
      () => {
        const e = document.currentScript;
        if (!(e instanceof HTMLScriptElement) || e === own) return false;
        return hit(`${e.src} ${e.textContent ?? ''}`);
      },
      'both',
    );
  },
  aost(path = '', needle = '') {
    const hit = matcher(needle);
    guardProp(path, () => hit(new Error().stack ?? ''), 'both');
  },
  set: (path = '', raw = '') => setConstant(path, constant(raw)),
  'trusted-set': (path = '', raw = '') => setConstant(path, jsonConstant(raw)),
  nowoif(pattern = '') {
    const hit = matcher(pattern);
    wrap(window, 'open', (native, self, args) => {
      const url = args[0] instanceof URL ? args[0].href : String(args[0] ?? '');
      return hit(url) ? decoy() : Reflect.apply(native, self, args);
    });
  },
  nostif: (needle, delay) => defuseTimer('setTimeout', needle, delay),
  nosiif: (needle, delay) => defuseTimer('setInterval', needle, delay),
  'nano-sib': (needle, delay, boost) => boostTimer('setInterval', needle, delay, boost),
  'nano-stb': (needle, delay, boost) => boostTimer('setTimeout', needle, delay, boost),
  aeld(type = '', needle = '') {
    const typeHit = matcher(type);
    const hit = matcher(needle);
    wrap(EventTarget.prototype, 'addEventListener', (native, self, args) => {
      if (typeHit(String(args[0])) && hit(args[1] ? String(args[1] as object) : '')) {
        return undefined;
      }
      return Reflect.apply(native, self, args);
    });
  },
  'no-fetch-if': noFetchIf,
  'no-xhr-if': noXhrIf,
  rmnt: (nodeName, pattern) => replaceNodeText(nodeName, pattern),
  rpnt: (nodeName, pattern, replacement = '') => replaceNodeText(nodeName, pattern, replacement),
  ra: (tokens = '', selector = '', behavior = '') =>
    strip(
      tokens,
      selector,
      behavior,
      (el, t) => el.removeAttribute(t),
      (t) => `[${t}]`,
    ),
  rc: (tokens = '', selector = '', behavior = '') =>
    strip(
      tokens,
      selector,
      behavior,
      (el, t) => el.classList.remove(t),
      (t) => `.${t}`,
    ),
  'noeval-if'(needle = '') {
    const hit = matcher(needle);
    wrap(window, 'eval', (native, self, args) =>
      hit(String(args[0])) ? undefined : Reflect.apply(native, self, args),
    );
  },
  'json-prune'(paths = '', required = '') {
    const list = words(paths);
    if (list.length === 0) return;
    const need = words(required);
    wrap(JSON, 'parse', (native, self, args) => {
      const v = Reflect.apply(native, self, args);
      pruneJson(v, list, need);
      return v;
    });
    wrap(Response.prototype, 'json', (native, self, args) =>
      (Reflect.apply(native, self, args) as Promise<unknown>).then((v) => {
        pruneJson(v, list, need);
        return v;
      }),
    );
  },
  'json-prune-fetch-response'(paths = '', required = '', ...rest) {
    const list = words(paths);
    if (list.length === 0) return;
    const need = words(required);
    const at = rest.indexOf('propsToMatch');
    const hit = requestMatcher(at >= 0 ? rest[at + 1] : '');
    wrap(window, 'fetch', (native, self, args) => {
      const out = Reflect.apply(native, self, args) as Promise<Response>;
      if (!hit(requestProps(args[0], args[1] as RequestInit | undefined))) return out;
      return out.then(async (res) => {
        try {
          const data: unknown = await res.clone().json();
          pruneJson(data, list, need);
          return new Response(JSON.stringify(data), res);
        } catch {
          return res;
        }
      });
    });
  },
  'set-cookie'(name, value, path) {
    setCookie(name, value, path);
  },
  'set-cookie-reload': (name, value, path) => reloadIf(setCookie(name, value, path)),
  'trusted-set-cookie-reload': (name, value) => reloadIf(trustedSetCookie(name, value)),
  'spoof-css': spoofCss,
  'json-edit': jsonEdit(false),
  'trusted-json-edit': jsonEdit(true),
  'json-edit-fetch-response': jsonEditFetch(false),
  'trusted-json-edit-fetch-response': jsonEditFetch(true),
  'json-edit-xhr-response': jsonEditXhr(false),
  'trusted-json-edit-xhr-response': jsonEditXhr(true),
  'trusted-replace-fetch-response': replaceFetchResponse,
  'm3u-prune': m3uPrune,
  'trusted-replace-outbound-text': replaceOutboundText,
  'trusted-prevent-dom-bypass': preventDomBypass,
  'trusted-replace-xhr-response'(pattern = '', replacement = '', props = '') {
    const edit = textReplacer(pattern, replacement);
    if (edit) filterXhrText(requestMatcher(props), edit);
  },
  'href-sanitizer': hrefSanitizer,
  'remove-cookie': removeCookies,
  nobab: () => fakeDetector('BlockAdBlock', 'blockAdBlock', 'SniffAdBlock', 'sniffAdBlock'),
  nofab: () => fakeDetector('FuckAdBlock', 'fuckAdBlock'),
  'popads-dummy'() {
    for (const name of ['PopAds', 'popns']) {
      Object.defineProperty(window, name, { configurable: true, value: {} });
    }
  },
  'json-prune-xhr-response': jsonPruneXhr,
  'xml-prune': xmlPrune,
  'refresh-defuser'() {
    watchDom(() => {
      for (const meta of document.querySelectorAll('meta[http-equiv="refresh" i]')) meta.remove();
    });
  },
  'set-attr': setAttr,
  'trusted-set-cookie'(name, value) {
    trustedSetCookie(name, value);
  },
  'trusted-set-local-storage-item': (key = '', value = '') =>
    localStorage.setItem(key, literalValue(value)),
  'trusted-set-session-storage-item': (key = '', value = '') =>
    sessionStorage.setItem(key, literalValue(value)),
  'prevent-innerHTML'(selector = '', needle = '') {
    const hit = matcher(needle);
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    const set = desc?.set;
    if (!desc || !set) return;
    Object.defineProperty(Element.prototype, 'innerHTML', {
      ...desc,
      set(this: Element, value: string) {
        if ((selector === '' || this.matches(selector)) && hit(String(value))) return;
        set.call(this, value);
      },
    });
  },
  norafif(needle = '') {
    const hit = matcher(needle);
    wrap(window, 'requestAnimationFrame', (native, self, args) => {
      if (hit(callbackText(args[0]))) args[0] = () => undefined;
      return Reflect.apply(native, self, args);
    });
  },
  'trusted-replace-argument': replaceArgument,
  'set-local-storage-item': (key, value) => setStorage(localStorage, key, value),
  'set-session-storage-item': (key, value) => setStorage(sessionStorage, key, value),
  nowebrtc() {
    for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
      if (!(name in window)) continue;
      Object.defineProperty(window, name, {
        configurable: true,
        value() {
          throw new DOMException('Blocked', 'NotAllowedError');
        },
      });
    }
  },
};
