import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROCEED_PRIORITY, proceed, wasProceeded } from '../background/security.ts';

type Rule = chrome.declarativeNetRequest.Rule;

function stubSession(): Rule[] {
  const rules: Rule[] = [{ id: 7, priority: 1, action: { type: 'block' }, condition: {} } as Rule];
  vi.stubGlobal('chrome', {
    declarativeNetRequest: {
      getSessionRules: () => Promise.resolve([...rules]),
      updateSessionRules: (u: chrome.declarativeNetRequest.UpdateRuleOptions) => {
        for (const r of u.addRules ?? []) {
          if (rules.some((x) => x.id === r.id)) return Promise.reject(new Error('not unique'));
          rules.push(r);
        }
        return Promise.resolve();
      },
    },
  });
  return rules;
}

describe('proceed past the warning page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens the host as a page and on its own pages, never inside other sites', async () => {
    const rules = stubSession();
    // Two clicks at once get their own numbers.
    await Promise.all([proceed('https://bad.example/x'), proceed('https://other.example/')]);
    await proceed('https://bad.example/again');
    const mine = rules.filter((r) => r.priority === PROCEED_PRIORITY);
    expect(mine).toHaveLength(4);
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
    const bad = mine.filter((r) => r.condition.requestDomains?.includes('bad.example'));
    expect(bad.map((r) => r.condition)).toEqual([
      { requestDomains: ['bad.example'], resourceTypes: ['main_frame'] },
      expect.objectContaining({
        requestDomains: ['bad.example'],
        initiatorDomains: ['bad.example'],
      }),
    ]);
    expect(bad[1]?.condition.resourceTypes).not.toContain('main_frame');
    expect(await wasProceeded('https://bad.example/y')).toBe(true);
  });
});
