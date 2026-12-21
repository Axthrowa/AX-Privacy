import { describe, expect, it } from 'vitest';
import { pageMark } from '../background/page-mark.ts';
import { markKey } from '../shared/page-mark.ts';

describe('pageMark', () => {
  it('marks fake-looking addresses and government sites, and nothing else', () => {
    expect(pageMark('https://denizbankk.com/')).toBe('warn');
    expect(pageMark('https://www.turkiye.gov.tr/')).toBe('gov');
    // Over http the government page may not be the real one.
    expect(pageMark('http://www.turkiye.gov.tr/')).toBe('');
    expect(pageMark('https://www.booking.com/')).toBe('');
    expect(pageMark('chrome://newtab/')).toBe('');
  });

  it('keys the stored mark by origin, so http and https are told apart', () => {
    expect(markKey('https://www.turkiye.gov.tr')).not.toBe(markKey('http://www.turkiye.gov.tr'));
  });
});
