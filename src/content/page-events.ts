// What the worker used to learn from navigation events, which wake it on every page. Here the page
// tells it only when there is something to do, so most pages of a site seen before cost nothing.
import { markKey } from '../shared/page-mark.ts';
import { send } from '../shared/send.ts';

const report = (event: 'shown' | 'reloaded' | 'changed' | 'leaving', to?: string) =>
  void send('page/event', { event, ...(to !== undefined && { to }) }).catch(() => undefined);
const withoutHash = (url: string) => url.split('#')[0] ?? url;

if (window === window.top) {
  // The icon's mark for this site; not remembered in private windows, so asked every time there.
  const key = markKey(location.origin);
  if (chrome.extension.inIncognitoContext) report('shown');
  else {
    void chrome.storage.local
      .get(key)
      .then((r) => {
        if (r[key] !== '') report('shown');
      })
      .catch(() => undefined);
  }

  const entry = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  if (entry?.type === 'reload') report('reloaded');

  // Not in every browser yet; where missing, pop-under redirects are still caught after a new tab.
  const nav = (globalThis as { navigation?: EventTarget }).navigation;
  nav?.addEventListener('navigate', (e) => {
    const { destination, userInitiated } = e as Event & {
      destination: { url: string; sameDocument: boolean };
      userInitiated: boolean;
    };
    if (destination.sameDocument) {
      if (withoutHash(destination.url) !== withoutHash(location.href)) report('changed');
    } else if (!userInitiated && new URL(destination.url).hostname !== location.hostname) {
      report('leaving', destination.url);
    }
  });
}
