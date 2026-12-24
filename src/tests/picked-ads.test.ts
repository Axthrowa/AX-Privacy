import { describe, expect, it } from 'vitest';
import { addPicked, MAX_PICKED, normalizePicked, pickedDomainOf } from '../engines/brain/picked.ts';

describe('picked ads list', () => {
  it('refreshes a domain picked again and keeps the newest MAX_PICKED', () => {
    let list = addPicked([], ['a.example', 'b.example'], 'x.example', 1);
    list = addPicked(list, ['a.example'], 'y.example', 2);
    expect(list).toEqual([
      { domain: 'b.example', site: 'x.example', at: 1 },
      { domain: 'a.example', site: 'y.example', at: 2 },
    ]);
    const many = Array.from({ length: MAX_PICKED + 5 }, (_, i) => `d${i}.example`);
    const full = addPicked([], many, 'x.example', 3);
    expect(full).toHaveLength(MAX_PICKED);
    expect(full.at(-1)?.domain).toBe(`d${MAX_PICKED + 4}.example`);
  });

  it('matches a host under a learned domain only', () => {
    const learned = new Set(['bet.example']);
    expect(pickedDomainOf('go.bet.example', learned)).toBe('bet.example');
    expect(pickedDomainOf('BET.example', learned)).toBe('bet.example');
    expect(pickedDomainOf('notbet.example', learned)).toBeNull();
    expect(pickedDomainOf('example', learned)).toBeNull();
  });

  it('drops stored entries of the wrong shape', () => {
    expect(normalizePicked('x')).toEqual([]);
    expect(
      normalizePicked([{ domain: 'a.example', site: 's', at: 1 }, { domain: 1 }, null]),
    ).toEqual([{ domain: 'a.example', site: 's', at: 1 }]);
  });
});
