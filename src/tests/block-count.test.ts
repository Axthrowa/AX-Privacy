import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockCount, MAX_COUNTED } from '../background/block-count.ts';

function setup(data = new Map<string, number[]>()) {
  const shown = vi.fn();
  const store = {
    get: async (k: string) => structuredClone(data.get(k)),
    set: async (k: string, v: number[]) => void data.set(k, structuredClone(v)),
    remove: async (k: string) => void data.delete(k),
  };
  return { counts: new BlockCount(store, shown), shown, data };
}

describe('BlockCount', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('counts an address once, however often it is asked for', async () => {
    const { counts } = setup();
    for (let i = 0; i < 50; i++) await counts.blocked(1, `https://t.example/log?n=${i}`);
    await counts.blocked(1, 'https://t.example/log#x');
    expect(await counts.count(1)).toBe(1);
    await counts.blocked(1, 'https://t.example/ad.js');
    await counts.blocked(2, 'https://t.example/log');
    expect(await counts.count(1)).toBe(2);
    expect(await counts.count(2)).toBe(1);
  });

  it('tells the badge once for a burst, and not at all for a repeat', async () => {
    const { counts, shown } = setup();
    await counts.blocked(1, 'https://t.example/a');
    await counts.blocked(1, 'https://t.example/b');
    await vi.runAllTimersAsync();
    expect(shown.mock.calls).toEqual([[1]]);
    await counts.blocked(1, 'https://t.example/a?again');
    await vi.runAllTimersAsync();
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('keeps the count when the worker sleeps, also when two events wake it', async () => {
    const { counts, data } = setup();
    await counts.blocked(1, 'https://t.example/a');
    await vi.runAllTimersAsync();
    const woken = setup(data).counts;
    await Promise.all([
      woken.blocked(1, 'https://t.example/a'),
      woken.blocked(1, 'https://t.example/b'),
    ]);
    expect(await woken.count(1)).toBe(2);
  });

  it('starts over on a new page and forgets a closed tab', async () => {
    const { counts, data } = setup();
    await counts.blocked(1, 'https://t.example/a');
    counts.reset(1);
    expect(await counts.count(1)).toBe(0);
    await counts.blocked(1, 'https://t.example/a');
    expect(await counts.count(1)).toBe(1);
    await vi.runAllTimersAsync();
    await counts.closed(1);
    expect(data.size).toBe(0);
  });

  it('stops at its limit', async () => {
    const { counts } = setup();
    for (let i = 0; i < MAX_COUNTED + 5; i++) await counts.blocked(1, `https://t.example/${i}`);
    expect(await counts.count(1)).toBe(MAX_COUNTED);
  });
});
