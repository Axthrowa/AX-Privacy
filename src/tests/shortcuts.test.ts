import { describe, expect, it, vi } from 'vitest';
import { createShortcuts } from '../background/shortcuts.ts';
import { defaultSettings } from '../storage/settings.ts';

function setup(pausedSites: string[] = []) {
  const route = vi.fn(async () => null);
  const reload = vi.fn(async () => undefined);
  const load = async () => ({ ...defaultSettings(), pausedSites });
  return { run: createShortcuts({ load, route, reload }), route, reload };
}
const tab = (url: string) => ({ id: 7, url }) as chrome.tabs.Tab;
const shop = tab('https://www.shop.example/login');

describe('shortcuts', () => {
  it('pauses the site, or lifts the pause, and reloads', async () => {
    const off = setup();
    await off.run('pause', shop);
    expect(off.route).toHaveBeenCalledWith({
      type: 'site/setPaused',
      site: 'shop.example',
      paused: true,
    });
    expect(off.reload).toHaveBeenCalledWith(7);
    const on = setup(['shop.example']);
    await on.run('pause', shop);
    expect(on.route).toHaveBeenCalledWith({
      type: 'site/setPaused',
      site: 'shop.example',
      paused: false,
    });
  });

  it('opens the way for a sign-in, allows windows and starts the picker', async () => {
    const { run, route, reload } = setup();
    await run('sign-in', shop);
    expect(route).toHaveBeenLastCalledWith({
      type: 'site/pauseBriefly',
      site: 'shop.example',
      minutes: 10,
    });
    await run('popups', shop);
    expect(route).toHaveBeenLastCalledWith({
      type: 'popup/setAllowed',
      site: 'shop.example',
      allowed: true,
    });
    expect(reload).toHaveBeenCalledTimes(2);
    await run('pick', shop);
    expect(route).toHaveBeenLastCalledWith({ type: 'picker/start', tabId: 7 });
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does nothing on browser pages and for unknown names', async () => {
    const { run, route } = setup();
    await run('pause', tab('brave://settings'));
    await run('pick', undefined);
    await run('other', shop);
    expect(route).not.toHaveBeenCalled();
  });
});
