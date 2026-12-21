import { describe, expect, it } from 'vitest';
import { lastingProblem, missingLines } from '../../e2e/site-verdict.ts';

/** Text lengths stand for page loads; AX is blamed when it shows less than 70%. */
const judge = (without: number, withAx: number) =>
  withAx < without * 0.7 ? `metin ${without} -> ${withAx}` : null;

describe('lastingProblem', () => {
  it('blames AX when every load with it lacks what every load without it has', () => {
    expect(lastingProblem([3134, 3200, 3134], [2100, 2173, 0], judge)).toBe('metin 3134 -> 2100');
  });

  it('does not when the page is as short by itself, or complete with AX, even once', () => {
    expect(lastingProblem([3134, 2202, 3134], [2173, 2173, 2173], judge)).toBeNull();
    expect(lastingProblem([3134, 3134, 3134], [0, 3000, 2173], judge)).toBeNull();
  });

  it('finds nothing without a load to compare', () => {
    expect(lastingProblem([], [0], judge)).toBeNull();
    expect(lastingProblem([3134], [], judge)).toBeNull();
  });
});

describe('missingLines', () => {
  it('lists what only the page without AX says, each once and cut short', () => {
    const long = 'x'.repeat(200);
    expect(missingLines(`Haber\nReklam\n\nReklam\n${long}`, 'Haber\n')).toEqual([
      'Reklam',
      'x'.repeat(80),
    ]);
  });
});
