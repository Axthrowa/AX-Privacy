import { describe, expect, it } from 'vitest';
import { cacheHost } from '../background/cosmetic.ts';
import { startKey, storedHost } from '../shared/cosmetic-cache.ts';

describe('stored page hiding', () => {
  it('keeps a frame per top site, so a site with hiding off never reads another site’s result', () => {
    const frame = (tabUrl?: string) =>
      cacheHost({ url: 'https://player.example/embed/1', tabUrl, frameId: 3 });
    expect(frame('https://news.example/a')).toBe('news.example>player.example');
    expect(frame('https://blog.example/b')).toBe('blog.example>player.example');
    expect(startKey(frame('https://news.example/a') ?? '')).not.toBe(
      startKey(frame('https://blog.example/b') ?? ''),
    );
    // Without the top site the frame is not stored at all.
    expect(frame()).toBeNull();
    expect(
      cacheHost({ url: 'https://news.example/a', tabUrl: 'https://news.example/a', frameId: 0 }),
    ).toBe('news.example');
  });

  it('reads the same host in the page as the worker stores', () => {
    expect(storedHost('player.example', false, 'news.example')).toBe('news.example>player.example');
    expect(storedHost('news.example', true, null)).toBe('news.example');
    // Firefox has no ancestorOrigins: frames ask the worker every time.
    expect(storedHost('player.example', false, null)).toBeNull();
    expect(storedHost('', true, null)).toBeNull();
  });
});
