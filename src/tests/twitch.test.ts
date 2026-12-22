import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  kickAdFreePlayback,
  playlistTools,
  twitchWorkerHook,
  withoutMiniPlayer,
} from '../engines/video/twitch.ts';

const tools = playlistTools();

const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=6000,RESOLUTION=1920x1080,FRAME-RATE=60.000,CODECS="avc1"
https://cdn.example/1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=640x360,FRAME-RATE=30.000,CODECS="avc1"
https://cdn.example/360.m3u8`;
const AD_MEDIA = `#EXTM3U
#EXT-X-DATERANGE:ID="stitched-ad",X-TV-TWITCH-AD-URL="https://ads.example/x"
#EXT-X-TWITCH-PREFETCH:https://ads.example/next.ts
#EXTINF:2.000,
https://ads.example/seg1.ts
#EXTINF:2.000,live
https://cdn.example/live1.ts`;
const CLEAN_MEDIA = `#EXTM3U
#EXTINF:2.000,live
https://cdn.example/live2.ts`;

describe('Twitch playlist tools', () => {
  it('reads variants with their resolution', () => {
    expect(tools.variants(MASTER)).toEqual([
      { url: 'https://cdn.example/1080.m3u8', resolution: '1920x1080', frameRate: '60.000' },
      { url: 'https://cdn.example/360.m3u8', resolution: '640x360', frameRate: '30.000' },
    ]);
  });

  it('strips only ad segments and hints', () => {
    const ads = new Set<string>();
    const out = tools.stripAds(AD_MEDIA, ads);
    expect([...ads]).toEqual(['https://ads.example/seg1.ts']);
    expect(out).toContain('https://cdn.example/live1.ts');
    expect(out).not.toContain('next.ts');
    expect(out).not.toContain('ads.example/x');
  });

  it('prefers the exact variant, else the nearest size', () => {
    const options = tools.variants(MASTER);
    const want = { url: '', resolution: '640x360', frameRate: '30.000' };
    expect(tools.closest(options, want)?.url).toContain('360');
    expect(tools.closest(options, { ...want, resolution: '1920x1200' })?.url).toContain('1080');
    expect(tools.closest([], want)).toBeNull();
  });
});

describe('Twitch worker hook', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.unstubAllGlobals();
  });

  function hooked(routes: Record<string, string>) {
    const calls: string[] = [];
    const tokenHeaders: HeadersInit[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith('data:')) return new Response('blank');
      if (url.includes('gql.twitch.tv')) {
        tokenHeaders.push(init?.headers ?? {});
        return new Response(
          JSON.stringify({ data: { streamPlaybackAccessToken: { signature: 's', value: 'v' } } }),
        );
      }
      const hit = Object.keys(routes).find((k) => url.includes(k));
      return hit ? new Response(routes[hit]) : new Response('', { status: 404 });
    }) as typeof fetch;
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('postMessage', vi.fn());
    twitchWorkerHook(tools);
    return { calls, tokenHeaders, fetch: globalThis.fetch };
  }

  it('serves the ad-free backup playlist during an ad, without credentials', async () => {
    const { calls, fetch: f } = hooked({
      'sig=': MASTER.replaceAll('cdn.example', 'backup.example'),
      '/channel/hls/': MASTER,
      'backup.example/1080.m3u8': CLEAN_MEDIA,
      'cdn.example/1080.m3u8': AD_MEDIA,
    });
    await f('https://usher.ttvnw.net/api/channel/hls/somebody.m3u8?a=1');
    const media = await (await f('https://cdn.example/1080.m3u8')).text();
    expect(media).toBe(CLEAN_MEDIA);
    expect(calls.some((u) => u.includes('gql.twitch.tv'))).toBe(true);
    expect(calls.some((u) => u.includes('sig=s') && u.includes('somebody.m3u8'))).toBe(true);
  });

  it('asks for backups without a device id, which makes Twitch put a preroll in front', async () => {
    const { tokenHeaders, fetch: f } = hooked({
      'sig=': MASTER.replaceAll('cdn.example', 'backup.example'),
      '/channel/hls/': MASTER,
      'backup.example/1080.m3u8': CLEAN_MEDIA,
      'cdn.example/1080.m3u8': AD_MEDIA,
    });
    await f('https://usher.ttvnw.net/api/channel/hls/somebody.m3u8?a=1');
    await f('https://cdn.example/1080.m3u8');
    expect(tokenHeaders.length).toBeGreaterThan(0);
    for (const headers of tokenHeaders) {
      expect(new Headers(headers).has('X-Device-Id')).toBe(false);
    }
  });

  it('falls back to swapping ad segments when no player type is ad-free', async () => {
    const { fetch: f } = hooked({
      '/channel/hls/': MASTER,
      'usher.ttvnw.net': MASTER,
      'cdn.example/1080.m3u8': AD_MEDIA,
    });
    await f('https://usher.ttvnw.net/api/channel/hls/somebody.m3u8');
    const media = await (await f('https://cdn.example/1080.m3u8')).text();
    expect(media).toContain('live1.ts');
    expect(await (await f('https://ads.example/seg1.ts')).text()).toBe('blank');
  });

  it('blanks ad segments in a Kick (Amazon IVS) playlist and says when the ad ends', async () => {
    const kick = 'https://x.euc11.playlist.live-video.net/v1/playlist/abc.m3u8';
    const { fetch: f } = hooked({ 'playlist.live-video.net': AD_MEDIA });
    const media = await (await f(kick)).text();
    expect(media).toContain('live1.ts');
    expect(await (await f('https://ads.example/seg1.ts')).text()).toBe('blank');
    expect(tools.hasAdSegments(CLEAN_MEDIA)).toBe(false);
    expect(
      tools.hasAdSegments(
        CLEAN_MEDIA.split(String.fromCharCode(10)).join(String.fromCharCode(13, 10)),
      ),
    ).toBe(false);
  });

  it('gets backup playlists before an ad and keeps them for the next ones', async () => {
    // Every new stream token starts with its own 30 s preroll: a backup asked for when the ad
    // starts is an ad too, and the picture went black. One asked for early has played it out.
    vi.useFakeTimers();
    try {
      const routes: Record<string, string> = {
        'sig=': MASTER.replaceAll('cdn.example', 'backup.example'),
        '/channel/hls/': MASTER,
        'backup.example/1080.m3u8': CLEAN_MEDIA,
        'cdn.example/1080.m3u8': CLEAN_MEDIA,
      };
      const { calls, fetch: f } = hooked(routes);
      const tokens = () => calls.filter((u) => u.includes('gql.twitch.tv')).length;
      await f('https://usher.ttvnw.net/api/channel/hls/somebody.m3u8');
      await f('https://cdn.example/1080.m3u8');
      await vi.advanceTimersByTimeAsync(60_000);
      const early = tokens();
      expect(early).toBeGreaterThan(0);
      for (let ad = 0; ad < 2; ad++) {
        routes['cdn.example/1080.m3u8'] = AD_MEDIA;
        expect(await (await f('https://cdn.example/1080.m3u8')).text()).toBe(CLEAN_MEDIA);
        routes['cdn.example/1080.m3u8'] = CLEAN_MEDIA;
        await f('https://cdn.example/1080.m3u8');
      }
      expect(tokens()).toBe(early);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks again for a backup whose playlist has gone away', async () => {
    const routes: Record<string, string> = {
      'sig=': MASTER.replaceAll('cdn.example', 'backup.example'),
      '/channel/hls/': MASTER,
      'cdn.example/1080.m3u8': AD_MEDIA,
    };
    const { calls, fetch: f } = hooked(routes);
    const tokens = () => calls.filter((u) => u.includes('gql.twitch.tv')).length;
    await f('https://usher.ttvnw.net/api/channel/hls/somebody.m3u8');
    await f('https://cdn.example/1080.m3u8');
    const first = tokens();
    routes['backup.example/1080.m3u8'] = CLEAN_MEDIA;
    expect(await (await f('https://cdn.example/1080.m3u8')).text()).toBe(CLEAN_MEDIA);
    expect(tokens()).toBeGreaterThan(first);
  });

  it('leaves playlists without ads and unrelated requests untouched', async () => {
    const { fetch: f } = hooked({
      '/channel/hls/': MASTER,
      'cdn.example/360.m3u8': CLEAN_MEDIA,
      'other.example/x': 'x',
    });
    await f('https://usher.ttvnw.net/api/channel/hls/somebody.m3u8');
    expect(await (await f('https://cdn.example/360.m3u8')).text()).toBe(CLEAN_MEDIA);
    expect(await (await f('https://other.example/x')).text()).toBe('x');
  });
});

describe('Twitch mini player', () => {
  const token = (playerType: string) =>
    JSON.stringify({
      operationName: 'PlaybackAccessToken',
      variables: { isLive: true, login: 'someone', playerType, platform: 'web' },
    });

  it('empties the token request for the mini player Twitch opens above the chat at an ad', () => {
    const init = { method: 'POST', body: token('picture-by-picture') };
    expect(withoutMiniPlayer(init)).toEqual({ method: 'POST', body: '' });
  });

  it('leaves the main player and other requests as they are', () => {
    const site = { method: 'POST', body: token('site') };
    expect(withoutMiniPlayer(site)).toBe(site);
    expect(withoutMiniPlayer(undefined)).toBeUndefined();
    const other = { method: 'POST', body: '{"operationName":"ChatList","picture-by-picture":1}' };
    expect(withoutMiniPlayer(other)).toBe(other);
  });
});

describe('Kick ad-free playlist', () => {
  const playlist =
    'https://x.us-west-2.playback.live-video.net/api/video/v1/us-west-2.1.channel.Ab.m3u8';
  const playback = {
    playback_url: { live: `${playlist}?token=ads`, vod: 'https://web.kick.com/v' },
  };

  it("plays the channel's ad-free playlist instead of the one ads are stitched into", () => {
    expect(kickAdFreePlayback(playback, `${playlist}?token=opt-out`)).toEqual({
      playback_url: { live: `${playlist}?token=opt-out`, vod: 'https://web.kick.com/v' },
    });
  });

  it('keeps the playlist when the other one belongs to another channel or is missing', () => {
    const other =
      'https://x.us-west-2.playback.live-video.net/api/video/v1/us-west-2.1.channel.Cd.m3u8';
    expect(kickAdFreePlayback(playback, `${other}?token=opt-out`)).toBe(playback);
    expect(kickAdFreePlayback(playback, undefined)).toBe(playback);
    expect(kickAdFreePlayback({ error: 1 }, `${playlist}?token=opt-out`)).toEqual({ error: 1 });
  });
});
