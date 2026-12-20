import { describe, expect, it } from 'vitest';
import { parseBlockedPopup } from '../engines/popup/notice.ts';

const parse = (v: unknown) => parseBlockedPopup(JSON.stringify(v));

describe('parseBlockedPopup', () => {
  it('reads a web address and a window without one', () => {
    expect(parse({ url: 'https://id.example/x?y=1', show: true })).toEqual({
      url: 'https://id.example/x?y=1',
      host: 'id.example',
      show: true,
    });
    expect(parse({ url: '', show: false })).toEqual({ url: null, host: '', show: false });
    expect(parse({ url: 'about:blank', show: true })?.url).toBeNull();
  });

  it('refuses what a page could forge', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'chrome://settings', 5, null])
      expect(parse({ url, show: true })).toBeNull();
    expect(parseBlockedPopup('{')).toBeNull();
    expect(parseBlockedPopup('null')).toBeNull();
    expect(parseBlockedPopup({ url: 'https://a.example/' })).toBeNull();
    expect(parse({ url: `https://a.example/${'x'.repeat(5000)}`, show: true })).toBeNull();
  });
});
