import { L } from '../shared/i18n.ts';

type Page = [id: string, label: string];

export const NAV: { title: string; pages: Page[] }[] = [
  {
    title: L('Koruma', 'Protection'),
    pages: [
      ['overview', L('Özet', 'Overview')],
      ['ads', L('Reklam', 'Ads')],
      ['popups', L('Pencereler', 'Windows')],
      ['video', 'Video'],
      ['brain', 'AX-Brain'],
    ],
  },
  {
    title: L('Gizlilik', 'Privacy'),
    pages: [
      ['privacy', L('Gizlilik', 'Privacy')],
      ['tracking', L('İzleme', 'Tracking')],
      ['fingerprint', L('Parmak izi', 'Fingerprint')],
      ['cookies', L('Çerez', 'Cookies')],
    ],
  },
  {
    title: L('Güvenlik', 'Security'),
    pages: [
      ['security', L('Güvenlik', 'Security')],
      ['scam', L('Dolandırıcılık', 'Scams')],
    ],
  },
  {
    title: L('Araçlar', 'Tools'),
    pages: [
      ['sites', L('Siteler', 'Sites')],
      ['lists', L('Listeler', 'Lists')],
      ['advanced', L('Gelişmiş', 'Advanced')],
      ['log', L('Filtre günlüğü', 'Filter log')],
      ['statistics', L('İstatistik', 'Statistics')],
      ['appearance', L('Görünüm', 'Appearance')],
      ['about', L('Hakkında', 'About')],
    ],
  },
];

/** Settings the search knows, by the exact text on their page; e2e/interface.spec.ts checks them. */
export const SETTINGS_INDEX: { page: string; label: string }[] = (
  [
    ['overview', L('Tüm koruma', 'All protection')],
    ['popups', L('Pop-up kalkanı', 'Pop-up shield')],
    ['popups', L('Hassasiyet', 'Sensitivity')],
    [
      'popups',
      L('Pencere engellenince sayfada bildir', 'Say on the page when a window is blocked'),
    ],
    ['brain', L('Gizleme eşiği', 'Hiding threshold')],
    ['brain', L('Katman 3: Gemini Nano', 'Layer 3: Gemini Nano')],
    ['brain', L('İzleyicileri ağ davranışından öğren', 'Learn trackers from network behavior')],
    ['brain', L('Kişisel model', 'Personal model')],
    ['privacy', L('Üçüncü taraf çerezlerini engelle', 'Block third-party cookies')],
    ['privacy', L('Başka sitelerin betiklerini engelle', 'Block scripts from other sites')],
    ['privacy', L('Çerez bildirimlerini otomatik reddet', 'Reject cookie notices automatically')],
    ['privacy', L('WebRTC ile yerel IP adresini gizle', 'Hide the local IP address from WebRTC')],
    ['privacy', L('Dil ve saat dilimini gizle', 'Hide language and time zone')],
    ['privacy', L('İzleme yönlendirmelerini atla', 'Skip tracking redirects')],
    ['privacy', L('Tarayıcının reklam API’lerini kapat', 'Turn off the browser’s ad APIs')],
    [
      'privacy',
      L('Ayrıntılı raporlar ve günlük istatistik', 'Detailed reports and daily statistics'),
    ],
    ['privacy', L('Parmak izi koruması', 'Fingerprint protection')],
    ['video', L('YouTube video reklamlarını kaldır', 'Remove YouTube video ads')],
    ['video', L('Twitch ve Kick video reklamlarını kaldır', 'Remove Twitch and Kick video ads')],
    ['video', L('Sponsorlu kartları işaretle', 'Mark sponsored cards')],
    ['video', L('Sponsorlu kartları tamamen gizle', 'Hide sponsored cards completely')],
    [
      'video',
      L(
        'YouTube sponsor bölümlerini atla (SponsorBlock)',
        'Skip YouTube sponsor segments (SponsorBlock)',
      ),
    ],
    ['lists', L('Listeleri otomatik güncelle', 'Update lists automatically')],
    ['lists', L('Kendi listelerim', 'My lists')],
    ['sites', L('Duraklatılan siteler', 'Paused sites')],
    ['advanced', L('Özel kurallar', 'Custom rules')],
    ['advanced', L('Dinamik kural matrisini kullan', 'Use the dynamic rule matrix')],
    ['appearance', L('Tema', 'Theme')],
    ['appearance', L('Renk', 'Color')],
    ['appearance', L('Simgede engellenen sayısını göster', 'Show the blocked count on the icon')],
    ['appearance', L('Sade popup', 'Compact popup')],
    ['about', L('Hakkında ve yedek', 'About and backup')],
  ] as Page[]
).map(([page, label]) => ({ page, label }));

/** Case, Turkish dotted/dotless i and accents do not matter: "cerez" finds "Çerez". */
const plain = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

export interface Hit {
  page: string;
  label: string;
  /** Name of the page a setting is on; absent when the hit is the page itself. */
  on?: string;
}

export function searchSettings(query: string): Hit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const pages = NAV.flatMap((g) => g.pages);
  const names = new Map(pages);
  const hits: Hit[] = [
    ...pages.map(([page, label]) => ({ page, label })),
    ...SETTINGS_INDEX.map((s) => ({ ...s, on: names.get(s.page) ?? '' })),
  ];
  return hits.filter((h) => {
    const text = plain(h.label);
    return words.every((w) => text.includes(w));
  });
}
