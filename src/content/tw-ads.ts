import {
  kickAdFreePlayback,
  playlistTools,
  twitchWorkerHook,
  withoutMiniPlayer,
} from '../engines/video/twitch.ts';

// MAIN world on Twitch and Kick. The Amazon IVS player downloads its playlists in a worker (from a
// blob on Twitch, from its own script file on Kick), so this puts the playlist filter in front of
// it. Other workers on the page are left alone.

const HOOK = `(${String(twitchWorkerHook)})((${String(playlistTools)})());\n`;

function blobText(url: string): string {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', url, false);
  xhr.send();
  return xhr.responseText;
}

function jumpToLive(): void {
  const video = document.querySelector('video');
  const end = video?.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0;
  if (video && end > video.currentTime + 1) video.currentTime = end - 0.5;
}

if (location.hostname === 'twitch.tv' || location.hostname.endsWith('.twitch.tv')) {
  const nativeFetch = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    return nativeFetch.call(this, input, withoutMiniPlayer(init));
  };
}

const KICK_PLAYBACK = /^https:\/\/web\.kick\.com\/api\/v1\/stream\/[^/?#]+\/playback(?:[?#]|$)/;

if (location.hostname === 'kick.com' || location.hostname.endsWith('.kick.com')) {
  const nativeFetch = window.fetch;
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
    const res = await nativeFetch.call(this, input, init);
    const url = input instanceof Request ? input.url : String(input);
    if (!res.ok || !KICK_PLAYBACK.test(url)) return res;
    try {
      // shortcut: the channel is the first part of the page address; other page shapes keep their ads.
      const slug = location.pathname.split('/')[1];
      const channel = (await (await nativeFetch(`/api/v2/channels/${slug}`)).json()) as {
        playback_url?: string;
      };
      const playback: unknown = await res.clone().json();
      const body = kickAdFreePlayback(playback, channel.playback_url);
      if (body === playback) return res;
      return new Response(JSON.stringify(body), {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    } catch {
      return res;
    }
  };
}

const NativeWorker = window.Worker;
window.Worker = class extends NativeWorker {
  constructor(url: string | URL, options?: WorkerOptions) {
    let target = url;
    const src = String(url);
    if (/\/amazon-ivs-wasmworker[^/]*\.js(?:[?#]|$)/.test(src)) {
      const abs = new URL(src, location.href).href;
      // In a blob the IVS worker loses its own address, so relative fetches (its .wasm file)
      // are resolved against the real script again.
      const base =
        `const axBase = ${JSON.stringify(abs)}; const axFetch = self.fetch.bind(self);` +
        'self.fetch = (i, o) => axFetch(typeof i === "string" && !/^[a-z][a-z0-9+.-]*:/i.test(i)' +
        ' ? new URL(i, axBase).href : i, o);';
      target = URL.createObjectURL(
        new Blob([`${base}\n${HOOK}importScripts(axBase);\n`], { type: 'text/javascript' }),
      );
    } else if (src.startsWith('blob:')) {
      try {
        const text = blobText(src);
        if (/wasmworker|amazon-ivs/i.test(text)) {
          target = URL.createObjectURL(new Blob([HOOK, text], { type: 'text/javascript' }));
        }
      } catch {
        // An unreadable blob runs as it was: the player must never lose its worker because of us.
      }
    }
    super(target, options);
    if (target !== url) {
      this.addEventListener('message', (e: MessageEvent<{ nexusTwitch?: string }>) => {
        if (e.data?.nexusTwitch === 'ad-end') jumpToLive();
      });
    }
  }
};
