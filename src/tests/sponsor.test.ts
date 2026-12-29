import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Segment } from '../shared/types.ts';

const VIDEO = 'dQw4w9WgXcQ';
const body = [
  { videoID: 'otherVideo1', segments: [{ category: 'sponsor', segment: [1, 50] }] },
  { videoID: VIDEO, segments: [{ category: 'sponsor', actionType: 'skip', segment: [10, 20] }] },
];

/** A fresh module (its back-off is module state) with session storage and the network stubbed. */
async function setup(answer: () => Promise<Response>) {
  vi.resetModules();
  const store: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    storage: {
      session: {
        get: (k: string) => Promise.resolve({ [k]: store[k] }),
        set: (v: Record<string, unknown>) => Promise.resolve(void Object.assign(store, v)),
      },
    },
  });
  const fetch = vi.fn((_url: string, init?: RequestInit) => {
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    return answer();
  });
  vi.stubGlobal('fetch', fetch);
  const { sponsorSegments } = await import('../background/sponsor.ts');
  return { sponsorSegments, fetch };
}

const json =
  (v: unknown, status = 200) =>
  () =>
    Promise.resolve(Response.json(v, { status }));

describe('sponsorSegments', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks once per video by hash prefix and answers again from the cache', async () => {
    const { sponsorSegments, fetch } = await setup(json(body));
    const first: Segment[] = await sponsorSegments(VIDEO);
    expect(first).toMatchObject([{ start: 10, end: 20, category: 'sponsor' }]);
    expect(await sponsorSegments(VIDEO)).toEqual(first);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).not.toContain(VIDEO);
  });

  it('takes 404 as no segments, and stops asking for a while after an error', async () => {
    const missing = await setup(json([], 404));
    expect(await missing.sponsorSegments(VIDEO)).toEqual([]);

    const down = await setup(() => Promise.reject(new DOMException('timed out', 'TimeoutError')));
    expect(await down.sponsorSegments(VIDEO)).toEqual([]);
    expect(await down.sponsorSegments('otherVideo1')).toEqual([]);
    expect(down.fetch).toHaveBeenCalledOnce();
  });
});
