/** The YouTube player element carries `ad-showing` while any ad plays, stitched-in or not. */
export const YOUTUBE_AD_SELECTOR = '.html5-video-player.ad-showing';
/** Twitch's ad label and countdown, and the "learn more" button EasyList also targets. */
export const TWITCH_AD_SELECTOR = [
  '[data-a-target="video-ad-label"]',
  '[data-a-target="video-ad-countdown"]',
  'button[aria-label="Learn more about this ad"]',
].join(', ');

/**
 * Twitch draws its ad banner ("stick around to support the stream"), countdown and progress bar
 * whenever it believes an ad plays, also while AX plays the stream in its place. The banner's box
 * is its parent, so it goes with the text. Hidden only: the muter still finds the label.
 */
export const TWITCH_AD_HIDE_CSS = `/* AX Privacy: hides Twitch's ad banner and countdown. */
div:has(> [data-a-target="video-ad-label"]),
${TWITCH_AD_SELECTOR},
[data-a-target="ad-countdown-progress-bar"] { display: none !important; }
`;

/** Sites the ad-time muting runs on (with subdomains). */
export const AD_MUTE_SITES = ['youtube.com', 'youtube-nocookie.com', 'twitch.tv'] as const;

const onSite = (hostname: string, site: string) =>
  hostname === site || hostname.endsWith(`.${site}`);

export function adSelectorFor(hostname: string): string | null {
  if (onSite(hostname, 'twitch.tv')) return TWITCH_AD_SELECTOR;
  if (onSite(hostname, 'youtube.com') || onSite(hostname, 'youtube-nocookie.com')) {
    return YOUTUBE_AD_SELECTOR;
  }
  return null;
}

/** The fastest rate browsers allow for media. */
export const AD_SPEED = 16;

/**
 * Plays media at AD_SPEED while an ad plays and puts back each one's own rate afterwards.
 */
export class AdSpeeder {
  private readonly rates = new Map<{ playbackRate: number }, number>();

  update(adPlaying: boolean, media: Iterable<{ playbackRate: number }>): void {
    if (adPlaying) {
      for (const m of media) {
        if (m.playbackRate === AD_SPEED) continue;
        if (!this.rates.has(m)) this.rates.set(m, m.playbackRate);
        m.playbackRate = AD_SPEED;
      }
      return;
    }
    for (const [m, rate] of this.rates) m.playbackRate = rate;
    this.rates.clear();
  }
}

/**
 * Mutes media while an ad plays and gives back only what it took: a video the user had muted stays
 * muted, and one the user unmutes during the ad is left alone.
 */
export class AdMuter {
  private readonly taken = new Set<{ muted: boolean }>();

  update(adPlaying: boolean, media: Iterable<{ muted: boolean }>): void {
    if (adPlaying) {
      for (const m of media) {
        if (!m.muted && !this.taken.has(m)) {
          m.muted = true;
          this.taken.add(m);
        }
      }
      return;
    }
    for (const m of this.taken) m.muted = false;
    this.taken.clear();
  }
}
