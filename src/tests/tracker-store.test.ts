import { describe, expect, it, vi } from 'vitest';

const saved: string[] = [];
let failures = 1;
vi.mock('../background/filters.ts', () => ({ db: () => Promise.resolve({}) }));
vi.mock('../storage/db.ts', () => ({
  allTrackers: () => Promise.resolve([]),
  clearTrackers: () => Promise.resolve(),
  saveTrackers: (_db: unknown, put: { domain: string }[]) => {
    if (failures-- > 0) return Promise.reject(new Error('disk full'));
    saved.push(...put.map((r) => r.domain));
    return Promise.resolve();
  },
}));

describe('learned tracker writes', () => {
  it('keeps a batch whose write failed and writes it with the next one', async () => {
    vi.useFakeTimers();
    const { installTrackerLearning, noteAdSources } = await import('../background/trackers.ts');
    installTrackerLearning(
      () => Promise.resolve({ on: true, allows: () => true }),
      () => undefined,
    );
    await noteAdSources('https://news.example/a', ['https://cdn.adsrv-nexus.com/b.jpg'], false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual(['adsrv-nexus.com']);
    vi.useRealTimers();
  });
});
