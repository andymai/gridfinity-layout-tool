import { isCurrencyCode } from './printSettings';
import type { PrintSettings } from './printSettings';

/**
 * Each currency with the regions that use it (ISO 4217 and ISO 3166 codes), and
 * a typical price of a 1 kg spool of PLA in it, as of December 2026: the market
 * median for USD, EUR, GBP, CAD and AUD, shop prices for CHF and CNY, and else
 * 20 US dollars at the exchange rate of 2026-12-12, rounded.
 */
const CURRENCIES: Readonly<Record<string, readonly [regions: string, pricePerKg?: number]>> = {
  AED: ['AE', 73],
  AFN: ['AF', 1300],
  ALL: ['AL', 1700],
  AMD: ['AM', 7200],
  AOA: ['AO', 19_000],
  ARS: ['AR', 33_000],
  AUD: ['AU CC CX HM KI NF NR TV', 30],
  AWG: ['AW', 36],
  AZN: ['AZ', 34],
  BAM: ['BA', 36],
  BBD: ['BB', 40],
  BDT: ['BD', 2500],
  BHD: ['BH', 8],
  BIF: ['BI', 60_000],
  BMD: ['BM', 20],
  BND: ['BN', 26],
  BOB: ['BO', 240],
  BRL: ['BR', 120],
  BSD: ['BS', 20],
  BTN: ['BT', 1900],
  BWP: ['BW', 300],
  BYN: ['BY', 61],
  BZD: ['BZ', 40],
  CAD: ['CA', 23],
  CDF: ['CD', 46_000],
  CHF: ['CH LI', 25],
  CLP: ['CL', 21_000],
  CNY: ['CN', 70],
  COP: ['CO', 70_000],
  CRC: ['CR', 8900],
  CUP: ['CU', 480],
  CVE: ['CV', 2000],
  CZK: ['CZ', 450],
  DJF: ['DJ', 3600],
  DKK: ['DK FO GL', 140],
  DOP: ['DO', 1200],
  DZD: ['DZ', 2800],
  EGP: ['EG', 1100],
  ERN: ['ER', 300],
  ETB: ['ET', 3200],
  EUR: [
    'AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT',
    20,
  ],
  FJD: ['FJ', 46],
  FKP: ['FK', 15],
  GBP: ['GB GG IM JE', 17],
  GEL: ['GE', 52],
  GHS: ['GH', 240],
  GIP: ['GI', 15],
  GMD: ['GM', 1500],
  GNF: ['GN', 180_000],
  GTQ: ['GT', 150],
  GYD: ['GY', 4200],
  HKD: ['HK', 160],
  HNL: ['HN', 540],
  HTG: ['HT', 2600],
  HUF: ['HU', 6800],
  IDR: ['ID', 370_000],
  ILS: ['IL PS', 66],
  INR: ['IN', 1900],
  IQD: ['IQ', 30_000],
  IRR: ['IR', 39_000_000],
  ISK: ['IS', 2500],
  JMD: ['JM', 3200],
  JOD: ['JO', 14],
  JPY: ['JP', 3200],
  KES: ['KE', 2600],
  KGS: ['KG', 1800],
  KHR: ['KH', 82_000],
  KMF: ['KM', 9100],
  KPW: ['KP'],
  KRW: ['KR', 27_000],
  KWD: ['KW', 6],
  KYD: ['KY', 17],
  KZT: ['KZ', 9400],
  LAK: ['LA', 450_000],
  LBP: ['LB', 1_800_000],
  LKR: ['LK', 6700],
  LRD: ['LR', 3300],
  LSL: ['LS', 350],
  LYD: ['LY', 130],
  MAD: ['MA EH', 200],
  MDL: ['MD', 370],
  MGA: ['MG', 92_000],
  MKD: ['MK', 1100],
  MMK: ['MM', 42_000],
  MNT: ['MN', 72_000],
  MOP: ['MO', 160],
  MRU: ['MR', 820],
  MUR: ['MU', 940],
  MVR: ['MV', 310],
  MWK: ['MW', 35_000],
  MXN: ['MX', 400],
  MYR: ['MY', 83],
  MZN: ['MZ', 1300],
  NAD: ['NA', 350],
  NGN: ['NG', 28_000],
  NIO: ['NI', 740],
  NOK: ['NO SJ BV', 200],
  NPR: ['NP', 3000],
  NZD: ['NZ CK NU PN TK', 37],
  OMR: ['OM', 8],
  PAB: ['PA', 20],
  PEN: ['PE', 69],
  PGK: ['PG', 91],
  PHP: ['PH', 1300],
  PKR: ['PK', 5500],
  PLN: ['PL', 83],
  PYG: ['PY', 130_000],
  QAR: ['QA', 73],
  RON: ['RO', 99],
  RSD: ['RS', 2200],
  RUB: ['RU', 1700],
  RWF: ['RW', 30_000],
  SAR: ['SA', 75],
  SBD: ['SB', 160],
  SCR: ['SC', 290],
  SDG: ['SD', 11_000],
  SEK: ['SE', 210],
  SGD: ['SG', 26],
  SHP: ['SH', 15],
  SOS: ['SO', 11_000],
  SRD: ['SR', 750],
  SSP: ['SS', 120_000],
  SYP: ['SY', 2400],
  SZL: ['SZ', 350],
  THB: ['TH', 680],
  TJS: ['TJ', 190],
  TMT: ['TM', 70],
  TND: ['TN', 62],
  TOP: ['TO', 49],
  TRY: ['TR', 1000],
  TTD: ['TT', 140],
  TWD: ['TW', 660],
  TZS: ['TZ', 54_000],
  UAH: ['UA', 910],
  UGX: ['UG', 83_000],
  USD: ['US AS BQ EC FM GU IO MH MP PR PW SV TC TL UM VG VI', 20],
  UYU: ['UY', 830],
  UZS: ['UZ', 240_000],
  VND: ['VN', 520_000],
  VUV: ['VU', 2400],
  WST: ['WS', 57],
  XAF: ['CF CG CM GA GQ TD', 12_000],
  XCD: ['AG AI DM GD KN LC MS VC', 54],
  XOF: ['BF BJ CI GW ML NE SN TG', 12_000],
  XPF: ['NC PF WF', 2200],
  YER: ['YE', 4800],
  ZAR: ['ZA', 350],
  ZMW: ['ZM', 430],
};

const FALLBACK = 'USD';
const FALLBACK_COST_PER_KG = 20;

/** A typical price of a 1 kg spool of PLA in the currency, or the US one where the table has none. */
export const typicalCostPerKg = (currency: string): number =>
  CURRENCIES[currency]?.[1] ?? FALLBACK_COST_PER_KG;

let byRegion: ReadonlyMap<string, string> | null = null;

const currencyOfRegion = (region: string): string | undefined => {
  byRegion ??= new Map(
    Object.entries(CURRENCIES).flatMap(([code, [regions]]) =>
      regions.split(' ').map((region) => [region, code] as const)
    )
  );
  return byRegion.get(region);
};

const regionOf = (tag: string): string | undefined => {
  try {
    // A bare language such as "de" names no region, and its likeliest one stands in.
    return new Intl.Locale(tag).maximize().region;
  } catch {
    return undefined;
  }
};

/** The currency of a cost: the reader's choice, else the one of the first region of their languages. */
export function costCurrency(chosen: string | null, languages: readonly string[]): string {
  if (isCurrencyCode(chosen)) return chosen;
  for (const tag of languages) {
    const region = regionOf(tag);
    const code = region === undefined ? undefined : currencyOfRegion(region);
    if (code !== undefined) return code;
  }
  return FALLBACK;
}

/** The reader's languages, or none where the code runs outside a browser. */
export const browserLanguages = (): readonly string[] =>
  typeof navigator === 'undefined' ? [] : navigator.languages;

/** The price of a kilogram of filament: the reader's own, else the typical one of the cost's currency. */
export const costPerKg = (
  settings: Pick<PrintSettings, 'filamentCostPerKg' | 'currency'>,
  languages: readonly string[] = browserLanguages()
): number =>
  settings.filamentCostPerKg ?? typicalCostPerKg(costCurrency(settings.currency, languages));

const formatters = new Map<string, Intl.NumberFormat>();

const formatterFor = (currency: string, locale: string, display: 'symbol' | 'narrowSymbol') => {
  const id = `${locale}|${currency}|${display}`;
  let format = formatters.get(id);
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: display,
    });
    formatters.set(id, format);
  }
  return format;
};

/** An amount in the currency, as the reader's language writes money. */
export const formatMoney = (amount: number, currency: string, locale: string): string =>
  formatterFor(currency, locale, 'symbol').format(amount);

/** The short sign of the currency, such as "$" or "€", for a unit such as "€/kg". */
export const currencySign = (currency: string, locale: string): string =>
  formatterFor(currency, locale, 'narrowSymbol')
    .formatToParts(0)
    .find((part) => part.type === 'currency')?.value ?? currency;

/** Every currency that the browser knows, with its name in the reader's language, by name. */
export function currencyNames(locale: string): readonly { code: string; name: string }[] {
  // Firefox before 86, a build target, has no DisplayNames: the code names the currency there.
  const names =
    typeof Intl.DisplayNames === 'function'
      ? new Intl.DisplayNames([locale], { type: 'currency' })
      : null;
  const codes =
    typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('currency')
      : Object.keys(CURRENCIES);
  return codes
    .map((code) => ({ code, name: names?.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}
