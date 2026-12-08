import { FiltersEngine } from '@ghostery/adblocker';
import { describe, expect, it } from 'vitest';
import { COSMETIC_ENGINE_CONFIG } from '../engines/adblock/engine-config.ts';
import { AD_HIDING } from '../engines/core/ad-hosts.ts';

describe('AD_HIDING', () => {
  const engine = FiltersEngine.parse(AD_HIDING.join('\n'), COSMETIC_ENGINE_CONFIG);
  const css = engine.getCosmeticsFilters({
    url: 'https://tube.example/',
    hostname: 'tube.example',
    domain: 'tube.example',
    getBaseRules: true,
    getInjectionRules: false,
    getExtendedRules: false,
    getRulesFromHostname: true,
    getRulesFromDOM: false,
  }).styles;
  it('parses every line and hides ad frames and disguised ad links on any site', () => {
    expect(engine.cosmetics.getFilters().length).toBe(AD_HIDING.length);
    expect(css).toContain('iframe[src*="//01tube.com/"]');
  });
  it('hides links to them once the page shows one', () => {
    const dom = engine.getCosmeticsFilters({
      url: 'https://tube.example/',
      hostname: 'tube.example',
      domain: 'tube.example',
      hrefs: ['https://tube.example/fh-out/?url=https%3A%2F%2Fshop.example%2F'],
      getBaseRules: false,
      getInjectionRules: false,
      getExtendedRules: false,
      getRulesFromHostname: false,
      getRulesFromDOM: true,
    }).styles;
    expect(dom).toContain('a[href*="/fh-out/?url="]');
  });
});
