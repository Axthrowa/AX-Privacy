// Checks that run on the page itself (content scripts): small on purpose, since every page loads
// them. The address checks with the big brand list and the public suffix list (tldts) live in
// heuristics.ts, in the background.

/**
 * Brands phishing pages commonly imitate, keyed by the name a lookalike would copy, with the
 * registrable domains the brand really uses. Heuristic only: a match is a reason to look twice.
 */
export const BRANDS: Readonly<Record<string, readonly string[]>> = {
  google: ['google.com', 'google.com.tr', 'youtube.com', 'gmail.com'],
  youtube: ['youtube.com', 'google.com'],
  gmail: ['gmail.com', 'google.com'],
  paypal: ['paypal.com', 'paypal.me'],
  apple: ['apple.com', 'icloud.com'],
  icloud: ['icloud.com', 'apple.com'],
  microsoft: ['microsoft.com', 'live.com', 'office.com', 'microsoftonline.com'],
  outlook: ['outlook.com', 'live.com', 'office.com'],
  amazon: ['amazon.com', 'amazon.com.tr'],
  facebook: ['facebook.com', 'fb.com'],
  instagram: ['instagram.com'],
  whatsapp: ['whatsapp.com', 'whatsapp.net'],
  netflix: ['netflix.com'],
  steamcommunity: ['steamcommunity.com', 'steampowered.com'],
  steampowered: ['steampowered.com', 'steamcommunity.com'],
  binance: ['binance.com', 'binance.tr'],
  coinbase: ['coinbase.com'],
  metamask: ['metamask.io'],
  ziraatbank: ['ziraatbank.com.tr'],
  garantibbva: ['garantibbva.com.tr'],
  akbank: ['akbank.com'],
  isbank: ['isbank.com.tr'],
  yapikredi: ['yapikredi.com.tr'],
  halkbank: ['halkbank.com.tr'],
  vakifbank: ['vakifbank.com.tr'],
  enpara: ['enpara.com'],
  edevlet: ['turkiye.gov.tr'],
  denizbank: ['denizbank.com'],
  kuveytturk: ['kuveytturk.com.tr'],
  sekerbank: ['sekerbank.com.tr'],
  fibabanka: ['fibabanka.com.tr'],
  odeabank: ['odeabank.com.tr'],
  anadolubank: ['anadolubank.com.tr'],
  alternatifbank: ['alternatifbank.com.tr'],
  turkiyefinans: ['turkiyefinans.com.tr'],
  qnbfinansbank: ['qnb.com.tr', 'qnbfinansbank.com'],
  ingbank: ['ing.com.tr'],
  papara: ['papara.com'],
  trendyol: ['trendyol.com'],
  hepsiburada: ['hepsiburada.com'],
  sahibinden: ['sahibinden.com'],
};

const SCAM_PHRASES = [
  /virus|malware|trojan|spyware|vir[uü]s|zararl[ıi] yaz[ıi]l[ıi]m/i,
  /(windows|microsoft|apple)\s*(defender|security|support|destek)/i,
  /(computer|pc|browser) (has been |is )?(blocked|locked|infected)|bilgisayar[ıi]n[ıi]z (engellendi|kilitlendi)/i,
  /call\s*(now|immediately|toll[- ]free|support)|hemen\s*aray[ıi]n|destek hatt[ıi]/i,
  /do not (close|restart|shut down)|kapatmay[ıi]n|yeniden ba[sş]latmay[ıi]n/i,
  /error\s*(code|#)\s*[:#]?\s*[0-9a-z]{3,}|hata kodu/i,
];
/** Toll-free and international support numbers as scam pages print them. */
const PHONE = /\+?\d[\d\s().-]{8,}\d/;

/**
 * A fake "your computer is infected, call this number" page: a phone number plus at least two
 * scam phrases. Text only; a real support page rarely talks about infections and blocked PCs.
 */
export function isSupportScam(text: string): boolean {
  if (!PHONE.test(text)) return false;
  let hits = 0;
  for (const phrase of SCAM_PHRASES) if (phrase.test(text) && ++hits >= 2) return true;
  return false;
}

/**
 * Fields a fake page wants besides the password: card number, expiry and code, one-time codes and
 * the Turkish ID number (TC Kimlik No). Locked with the password while sign-in is stopped.
 */
export const SENSITIVE_FIELDS = [
  'input[type="password"]',
  'input[autocomplete^="cc-"]',
  'input[autocomplete="one-time-code"]',
  ...[
    'tckn',
    'tckimlik',
    'tc_kimlik',
    'kimlikno',
    'cardnumber',
    'card_number',
    'cvv',
    'cvc',
  ].flatMap((w) => [`input[name*="${w}" i]`, `input[id*="${w}" i]`]),
].join(', ');

/** Lower case, Turkish and other accents folded, so "Garanti BBVA Şube" reads "garanti bbva sube". */
const fold = (s: string) =>
  s.replace(/[İI]/g, 'i').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Brands a page names, as single words or two words written apart ("e-Devlet", "Garanti BBVA"). */
export function brandsNamed(text: string): string[] {
  const words = fold(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const said = new Set(words);
  for (let i = 0; i + 1 < words.length; i++) said.add(`${words[i]}${words[i + 1]}`);
  return Object.keys(BRANDS).filter((b) => said.has(b));
}

/** Hosts on a brand's domain where anyone can publish a page, a sign-in form included. */
const USER_CONTENT = [
  'sites.google.com',
  'docs.google.com',
  'script.google.com',
  'forms.office.com',
  'onedrive.live.com',
];

/** Turkish public offices a page names in its title, site name or logo (folded text). */
const GOV_OFFICE =
  /\b(?:bakanligi|belediyesi|valiligi|kaymakamligi)\b|cumhurbaskanligi|gelir idaresi|sosyal guvenlik kurumu|emniyet genel mudurlugu|jandarma genel komutanligi/;

/**
 * The brand a sign-in page claims to be (title, site name, logo) while its address is none of that
 * brand's domains; null when it names none or is one of them.
 */
export function loginBrandMismatch(pageUrl: string, text: string): string | null {
  let host: string;
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    return null;
  }
  const named = brandsNamed(text);
  const under = (d: string) => host === d || host.endsWith(`.${d}`);
  // A real site of any brand it names (google.com saying "Google, YouTube") is fine; a page
  // anyone can publish on a brand's domain (sites.google.com) is not that brand's own.
  const owns = (d: string) => under(d) && !USER_CONTENT.some(under);
  if (named.some((b) => BRANDS[b]?.some(owns))) return null;
  // A page dressed as a ministry or municipality claims the state; e-Devlet stands for it.
  return named[0] ?? (GOV_OFFICE.test(fold(text)) ? 'edevlet' : null);
}
