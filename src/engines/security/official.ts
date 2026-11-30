import { parse } from 'tldts';

/**
 * Registry zones only a government can register in: the `.gov` and `.mil` top-level domains and a
 * country's government second level (gov.tr, gov.uk, gouv.fr, gob.mx, go.jp, govt.nz, gv.at ...).
 * Checked against the public suffix list, so a private "go.co" or "gov.tr.example.com" never counts.
 */
const GOV_ZONE = /^(?:gov|mil|(?:gov|gob|gouv|govt|go|gv|gub|mil)\.[a-z]{2})$/;
/** Turkish municipalities, police and armed forces; India's and Canada's government zones. */
const GOV_ZONES_EXTRA = new Set(['bel.tr', 'pol.tr', 'tsk.tr', 'nic.in', 'gc.ca']);
/** Turkish universities and schools: closed zones only accredited institutions can register. */
const EDU_ZONES = new Set(['edu.tr', 'k12.tr']);
/**
 * Registrable domains of the banks licensed in Turkey (BDDK list) and the central bank's payment
 * brands. Exact domains only: "ziraatbank.com.tr" counts, "ziraatbank-giris.com" never does.
 */
const BANK_DOMAINS = new Set([
  'ziraatbank.com.tr',
  'ziraatkatilim.com.tr',
  'halkbank.com.tr',
  'vakifbank.com.tr',
  'vakifkatilim.com.tr',
  'emlakkatilim.com.tr',
  'isbank.com.tr',
  'garantibbva.com.tr',
  'akbank.com',
  'yapikredi.com.tr',
  'qnb.com.tr',
  'enpara.com',
  'denizbank.com',
  'teb.com.tr',
  'cepteteb.com.tr',
  'ing.com.tr',
  'hsbc.com.tr',
  'sekerbank.com.tr',
  'anadolubank.com.tr',
  'fibabanka.com.tr',
  'odeabank.com.tr',
  'alternatifbank.com.tr',
  'burgan.com.tr',
  'icbc.com.tr',
  'kuveytturk.com.tr',
  'albaraka.com.tr',
  'turkiyefinans.com.tr',
  'aktifbank.com.tr',
]);
/** Official government sites outside such zones. */
const GOV_DOMAINS = new Set([
  'admin.ch',
  'europa.eu',
  'canada.ca',
  'bund.de',
  'bundesregierung.de',
  'service-public.fr',
]);

/**
 * The government zone or domain `host` belongs to ("gov.tr", "europa.eu"), or null. Address only:
 * a page on an official zone can still be hacked, but the address itself cannot be faked.
 */
export function officialGov(host: string): string | null {
  const p = parse(host, { allowPrivateDomains: true });
  if (!p.isIcann || !p.publicSuffix) return null;
  if (GOV_ZONE.test(p.publicSuffix) || GOV_ZONES_EXTRA.has(p.publicSuffix)) return p.publicSuffix;
  return p.domain && GOV_DOMAINS.has(p.domain) ? p.domain : null;
}

export type OfficialKind = 'gov' | 'edu' | 'bank';
export interface Official {
  kind: OfficialKind;
  /** The zone or domain that makes it official: "gov.tr", "edu.tr", "ziraatbank.com.tr". */
  name: string;
}

/** A government site, a Turkish university or school, or a Turkish bank, by address; or null. */
export function officialSite(host: string): Official | null {
  const gov = officialGov(host);
  if (gov) return { kind: 'gov', name: gov };
  const p = parse(host, { allowPrivateDomains: true });
  if (!p.isIcann || !p.publicSuffix) return null;
  if (EDU_ZONES.has(p.publicSuffix)) return { kind: 'edu', name: p.publicSuffix };
  return p.domain && BANK_DOMAINS.has(p.domain) ? { kind: 'bank', name: p.domain } : null;
}

/** Address words that claim a government: whole labels or label parts. */
const GOV_WORDS = new Set([
  'gov',
  'gob',
  'gouv',
  'govt',
  'egov',
  'edevlet',
  'devlet',
  'government',
]);
/** Inside one label ("turkiyegov", "edevletgiris"): only words too long to occur by chance. */
const GOV_PARTS = ['edevlet', 'government', 'turkiyegov', 'govtr'];

/**
 * Turkish words for public offices, inside an address label ("ankarabelediyesi-odeme.com").
 * Weaker than the words above: a news or business site may use them too.
 */
const GOV_HINTS = [
  'belediye',
  'bakanlig',
  'bakanlik',
  'valilig',
  'kaymakamlig',
  'cumhurbaskan',
  'emniyetgenel',
  'jandarma',
  'gelirdaresi',
  'vergiiade',
  'sgkiade',
  'hgsodeme',
  'pttkargo',
];

/** The public-office word in a non-government address, or null. Only for hosts not official. */
export function govHint(host: string): string | null {
  const flat = host.toLowerCase();
  return GOV_HINTS.find((w) => flat.includes(w) || flat.replace(/-/g, '').includes(w)) ?? null;
}

/**
 * The government word a non-government address uses ("turkiye-gov-tr.com",
 * "www.turkiye.gov.tr.login.example"), or null. Only call for hosts officialGov() rejected.
 */
export function govClaim(host: string): string | null {
  const labels = host.toLowerCase().split('.');
  for (const part of labels.flatMap((l) => l.split('-'))) {
    if (GOV_WORDS.has(part)) return part;
  }
  for (const label of labels) {
    const flat = label.replace(/-/g, '');
    const hit = GOV_PARTS.find((w) => flat.includes(w));
    if (hit) return hit;
  }
  return null;
}
