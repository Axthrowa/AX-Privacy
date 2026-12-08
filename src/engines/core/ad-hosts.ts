/**
 * Ad and tracking hosts the bundled lists missed, found by crawling sites with AX on (see
 * CHANGELOG): third-party iframes, scripts and pings of pop-under and banner networks, and one
 * analytics collector. Blocked only as third parties, below every list exception.
 */
export const AD_HOSTS = [
  '01tube.com',
  'bysejikuar.com',
  'deepdresszone.com',
  'deepnudehd.com',
  'displayendpointstarring.com',
  'dizzuqnal.in',
  'f4pz.com',
  'fedy.io',
  'findcam.com',
  'fpgvjbo5k8c8rd.org',
  'ftodadar.in',
  'genspicy.ai',
  'imlmediahub.com',
  'kc4xmp9o.com',
  'mydaddy.cc',
  'nelvoroq.com',
  'porndude.tv',
  'ruhmcaga.in',
  'sinkersstereom.com',
  'trackhaven.com',
];

/**
 * Element hiding that goes with the hosts above, plus ad links that point at the page's own site.
 * A blocked ad frame still leaves its empty box among the video thumbnails; these hide it.
 */
export const AD_HIDING = [
  ...AD_HOSTS.map((h) => `##iframe[src*="//${h}/"], iframe[src*=".${h}/"]`),
  // Affiliate thumbnails dressed as videos (FapHouse), and live-cam banners on tube sites.
  '##a[href*="/fh-out/?url="]',
  '##a[href*="/linkout/"][href*="placement=banner"]',
  // White-label live-cam spots (Stripchat): `go.<site>.cam/?userId=…&targetDomain=…&sourceId=…`.
  '##a[href*="targetDomain="][href*="sourceId="]',
  'inxxx.com##a[href*="/to/"]',
];
