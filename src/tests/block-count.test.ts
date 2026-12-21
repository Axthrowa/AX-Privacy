import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockCount, MAX_COUNTED } from '../background/block-count.ts';

function setup(data = new Map<string, unknown>()) {
  const shown = vi.fn();
  const store = {
    get: async (k: string) => structuredClone(data.get(k)) as never,
    set: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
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

  it('starts over when the page changes its address by script', async () => {
    const { counts } = setup();
    await counts.blocked(1, 'https://t.example/a');
    await counts.reset(1);
    expect(await counts.count(1)).toBe(0);
    await counts.blocked(1, 'https://t.example/a');
    expect(await counts.count(1)).toBe(1);
  });

  it('starts over when a blocked request comes from another page of the tab', async () => {
    const { counts, data } = setup();
    await counts.blocked(1, 'https://t.example/a', 'doc-1');
    await counts.blocked(1, 'https://t.example/b', 'doc-1');
    expect(await counts.count(1, 'doc-1')).toBe(2);
    // The browser cleared the icon itself; the new page has blocked nothing yet.
    expect(await counts.count(1, 'doc-2')).toBe(0);
    await counts.blocked(1, 'https://t.example/a', 'doc-2');
    expect(await counts.count(1, 'doc-2')).toBe(1);
    expect(await counts.count(1)).toBe(1);
    // Asleep and woken again: the page it counted for is remembered too.
    await vi.runAllTimersAsync();
    expect(await setup(data).counts.count(1, 'doc-1')).toBe(0);
    expect(await setup(data).counts.count(1, 'doc-2')).toBe(1);
  });

  it('keeps every address when the first ones of a new page come at once', async () => {
    const { counts } = setup();
    await counts.blocked(1, 'https://ads.example/old.js', 'doc-1');
    await Promise.all(
      ['a', 'b', 'c'].map((f) => counts.blocked(1, `https://ads.example/${f}.js`, 'doc-2')),
    );
    expect(await counts.count(1, 'doc-2')).toBe(3);
  });

  it('reads the count an older version stored', async () => {
    const { counts } = setup(new Map([['blocked:1', [11, 12]]]));
    expect(await counts.count(1, 'doc-1')).toBe(2);
  });

  it('stops at its limit', async () => {
    const { counts } = setup();
    for (let i = 0; i < MAX_COUNTED + 5; i++) await counts.blocked(1, `https://t.example/${i}`);
    expect(await counts.count(1)).toBe(MAX_COUNTED);
  });
});
