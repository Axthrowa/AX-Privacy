import { L } from '../shared/i18n.ts';
import type { Message } from '../shared/messages.ts';
import type { Settings } from '../shared/types.ts';
import { siteKey } from '../shared/url.ts';

interface Deps {
  load(): Promise<Settings>;
  route(message: Message): Promise<unknown>;
  reload(tabId: number): Promise<unknown>;
}

/** What a keyboard shortcut or a right-click menu item does to the tab it was used on. */
export function createShortcuts({ load, route, reload }: Deps) {
  return async (name: string, tab: chrome.tabs.Tab | undefined): Promise<void> => {
    const site = siteKey(tab?.url);
    if (tab?.id === undefined || site === null) return;
    switch (name) {
      case 'pick':
        await route({ type: 'picker/start', tabId: tab.id });
        return;
      case 'pause': {
        const paused = !(await load()).pausedSites.includes(site);
        await route({ type: 'site/setPaused', site, paused });
        break;
      }
      case 'sign-in':
        await route({ type: 'site/pauseBriefly', site, minutes: 10 });
        break;
      case 'popups':
        await route({ type: 'popup/setAllowed', site, allowed: true });
        break;
      default:
        return;
    }
    await reload(tab.id);
  };
}

const MENU: [id: string, title: string][] = [
  ['pick', L('Sayfadan öğe seç ve gizle', 'Pick an element and hide it')],
  ['sign-in', L('Giriş çalışmıyor: 10 dakika duraklat', 'Sign-in is stuck: pause for 10 minutes')],
  ['popups', L('Bu sitede pencerelere izin ver', 'Allow windows on this site')],
  ['pause', L('Bu sitede duraklat / sürdür', 'Pause / resume on this site')],
];

/** The browser keeps the items, so once per version is enough. */
export async function createMenu(): Promise<void> {
  await chrome.contextMenus.removeAll();
  for (const [id, title] of MENU) {
    chrome.contextMenus.create({
      id,
      title,
      contexts: ['page', 'link', 'image', 'video', 'frame'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
    });
  }
}
