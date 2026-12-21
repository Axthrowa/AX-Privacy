// On a paused site: the icon says OFF. The browser clears a tab's icon when it loads a new page.
import { send } from '../shared/send.ts';

if (window === window.top) void send('page/event', { event: 'shown' }).catch(() => undefined);
