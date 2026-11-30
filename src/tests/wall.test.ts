import { describe, expect, it } from 'vitest';
import { isWallText } from '../engines/adblock/wall.ts';

describe('isWallText', () => {
  it('flags walls asking to turn the ad blocker off, in several languages', () => {
    for (const text of [
      "You're using an ad blocker. To view this video, please disable your ad blocker for our site.",
      'AdBlock detected! Please add us to your whitelist.',
      'Reklam engelleyici tespit edildi. Lütfen siteyi görüntülemek için kapatın.',
      'Bitte deaktivieren Sie Ihren Werbeblocker.',
      'Veuillez désactiver votre bloqueur de publicité.',
    ]) {
      expect(isWallText(text), text).toBe(true);
    }
  });

  it('leaves other text alone', () => {
    expect(isWallText('Subscribe to our newsletter. You can turn it off any time.')).toBe(false);
    expect(isWallText('We use cookies. Disable them in settings.')).toBe(false);
    // An article about ad blockers is long.
    expect(isWallText(`How to disable an ad blocker. ${'x'.repeat(2000)}`)).toBe(false);
  });
});
