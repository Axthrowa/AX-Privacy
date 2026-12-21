import { describe, expect, it } from 'vitest';
import { createDefaultModel } from '../engines/brain/brain.ts';
import {
  BRAIN_KEY,
  localBrain,
  localBrainKeys,
  NANO_KEY,
  PAUSED_KEY,
  siteInfoKey,
} from '../engines/brain/local.ts';

const host = 'www.news.example';
const known = { [siteInfoKey(host)]: { root: 'news.example', site: 'news.example' } };

describe('localBrain', () => {
  it('answers from storage once the site is known, with the learned model', () => {
    const model = { ...createDefaultModel(), threshold: 0.9 };
    expect(localBrain({ ...known, [BRAIN_KEY]: model }, host)).toEqual({
      model,
      nano: false,
      root: 'news.example',
    });
    // lastUpdated is a timestamp, so only the learned part is compared.
    expect(localBrain(known, host)?.model.weights).toEqual(createDefaultModel().weights);
  });

  it('leaves the answer to the worker for a new site and while layer 3 is on', () => {
    expect(localBrain({}, host)).toBeUndefined();
    expect(localBrain({ [siteInfoKey(host)]: 'news.example' }, host)).toBeUndefined();
    expect(localBrain({ ...known, [NANO_KEY]: true }, host)).toBeUndefined();
  });

  it('rests on a site only until its pause ends', () => {
    const paused = { ...known, [PAUSED_KEY]: { 'news.example': 1000 } };
    expect(localBrain(paused, host, 999)).toBeNull();
    expect(localBrain(paused, host, 1000)).not.toBeNull();
    expect(localBrain({ ...known, [PAUSED_KEY]: { 'other.example': 1000 } }, host, 1)).toBeTruthy();
  });

  it('reads every key it decides by', () => {
    expect(localBrainKeys(host).sort()).toEqual(
      [siteInfoKey(host), BRAIN_KEY, NANO_KEY, PAUSED_KEY].sort(),
    );
  });
});
