import { isCurrencyCode } from './printSettings';

/** Each currency with the regions that use it, as ISO 4217 and ISO 3166 codes. */
const REGIONS: Readonly<Record<string, string>> = {
  AED: 'AE',
  AFN: 'AF',
  ALL: 'AL',
  AMD: 'AM',
  AOA: 'AO',
  ARS: 'AR',
  AUD: 'AU CC CX HM KI NF NR TV',
  AWG: 'AW',
  AZN: 'AZ',
  BAM: 'BA',
  BBD: 'BB',
  BDT: 'BD',
  BHD: 'BH',
  BIF: 'BI',
  BMD: 'BM',
  BND: 'BN',
  BOB: 'BO',
  BRL: 'BR',
  BSD: 'BS',
  BTN: 'BT',
  BWP: 'BW',
  BYN: 'BY',
  BZD: 'BZ',
  CAD: 'CA',
  CDF: 'CD',
  CHF: 'CH LI',
  CLP: 'CL',
  CNY: 'CN',
  COP: 'CO',
  CRC: 'CR',
  CUP: 'CU',
  CVE: 'CV',
  CZK: 'CZ',
  DJF: 'DJ',
  DKK: 'DK FO GL',
  DOP: 'DO',
  DZD: 'DZ',
  EGP: 'EG',
  ERN: 'ER',
  ETB: 'ET',
  EUR: 'AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT',
  FJD: 'FJ',
  FKP: 'FK',
  GBP: 'GB GG IM JE',
  GEL: 'GE',
  GHS: 'GH',
  GIP: 'GI',
  GMD: 'GM',
  GNF: 'GN',
  GTQ: 'GT',
  GYD: 'GY',
  HKD: 'HK',
  HNL: 'HN',
  HTG: 'HT',
  HUF: 'HU',
  IDR: 'ID',
  ILS: 'IL PS',
  INR: 'IN',
  IQD: 'IQ',
  IRR: 'IR',
  ISK: 'IS',
  JMD: 'JM',
  JOD: 'JO',
  JPY: 'JP',
  KES: 'KE',
  KGS: 'KG',
  KHR: 'KH',
  KMF: 'KM',
  KPW: 'KP',
  KRW: 'KR',
  KWD: 'KW',
  KYD: 'KY',
  KZT: 'KZ',
  LAK: 'LA',
  LBP: 'LB',
  LKR: 'LK',
  LRD: 'LR',
  LSL: 'LS',
  LYD: 'LY',
  MAD: 'MA EH',
  MDL: 'MD',
  MGA: 'MG',
  MKD: 'MK',
  MMK: 'MM',
  MNT: 'MN',
  MOP: 'MO',
  MRU: 'MR',
  MUR: 'MU',
  MVR: 'MV',
  MWK: 'MW',
  MXN: 'MX',
  MYR: 'MY',
  MZN: 'MZ',
  NAD: 'NA',
  NGN: 'NG',
  NIO: 'NI',
  NOK: 'NO SJ BV',
  NPR: 'NP',
  NZD: 'NZ CK NU PN TK',
  OMR: 'OM',
  PAB: 'PA',
  PEN: 'PE',
  PGK: 'PG',
  PHP: 'PH',
  PKR: 'PK',
  PLN: 'PL',
  PYG: 'PY',
  QAR: 'QA',
  RON: 'RO',
  RSD: 'RS',
  RUB: 'RU',
  RWF: 'RW',
  SAR: 'SA',
  SBD: 'SB',
  SCR: 'SC',
  SDG: 'SD',
  SEK: 'SE',
  SGD: 'SG',
  SHP: 'SH',
  SOS: 'SO',
  SRD: 'SR',
  SSP: 'SS',
  SYP: 'SY',
  SZL: 'SZ',
  THB: 'TH',
  TJS: 'TJ',
  TMT: 'TM',
  TND: 'TN',
  TOP: 'TO',
  TRY: 'TR',
  TTD: 'TT',
  TWD: 'TW',
  TZS: 'TZ',
  UAH: 'UA',
  UGX: 'UG',
  USD: 'US AS BQ EC FM GU IO MH MP PR PW SV TC TL UM VG VI',
  UYU: 'UY',
  UZS: 'UZ',
  VND: 'VN',
  VUV: 'VU',
  WST: 'WS',
  XAF: 'CF CG CM GA GQ TD',
  XCD: 'AG AI DM GD KN LC MS VC',
  XOF: 'BF BJ CI GW ML NE SN TG',
  XPF: 'NC PF WF',
  YER: 'YE',
  ZAR: 'ZA',
  ZMW: 'ZM',
};

const FALLBACK = 'USD';

let byRegion: ReadonlyMap<string, string> | null = null;

const currencyOfRegion = (region: string): string | undefined => {
  byRegion ??= new Map(
    Object.entries(REGIONS).flatMap(([code, regions]) =>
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
      : Object.keys(REGIONS);
  return codes
    .map((code) => ({ code, name: names?.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}
