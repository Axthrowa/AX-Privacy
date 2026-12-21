import { describe, expect, it } from 'vitest';
import { isBeside, opensMenu } from '../engines/brain/menu.ts';

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});
const view = { width: 1200, height: 800 };

describe('opensMenu', () => {
  const control = (attrs: Record<string, string>) => ({
    getAttribute: (name: string) => attrs[name] ?? null,
  });
  it('believes only a control that says it opens something', () => {
    expect(opensMenu(control({ 'aria-haspopup': 'menu' }))).toBe(true);
    expect(opensMenu(control({ 'aria-expanded': 'false' }))).toBe(true);
    expect(opensMenu(control({ 'aria-haspopup': 'false' }))).toBe(false);
    expect(opensMenu(control({ class: 'avatar' }))).toBe(false);
  });
});

describe('isBeside', () => {
  const button = box(1140, 10, 40, 40);
  it('is true for a menu that drops down from its button', () => {
    expect(isBeside(box(880, 58, 300, 400), button, view)).toBe(true);
    expect(isBeside(box(880, 10, 300, 400), button, view)).toBe(true);
  });
  it('is false for a layer elsewhere, one over the page, and one not drawn', () => {
    expect(isBeside(box(0, 550, 300, 250), button, view)).toBe(false);
    expect(isBeside(box(0, 0, 1200, 800), button, view)).toBe(false);
    expect(isBeside(box(0, 0, 0, 0), box(0, 0, 40, 40), view)).toBe(false);
  });
});
