/**
 * Curated printer list for the print-report form.
 *
 * A closed list keeps the data aggregatable: free text turns "X1C", "x1
 * carbon" and "Bambu X1C" into three unrelated values, so "12 people printed
 * this, 5 on an X1C" would never be computable. The `other` escape hatch plus a
 * length-capped free-text field means nobody with an uncommon machine is locked
 * out of reporting a print.
 *
 * Labels are hardware model names, so they are NOT translated: a Prusa MK4 is a
 * Prusa MK4 in every locale. The `other` entry is the exception, since "Other"
 * is ordinary UI copy rather than a product name. Its label here is an English
 * fallback; `COMMUNITY_PRINTER_OTHER` is exported so a picker can match that
 * entry and substitute a translated label.
 *
 * Maintained by PR. Adding an id is safe; removing one is not, because stored
 * prints reference it (`printerLabel` falls back to the raw id).
 *
 * MIRROR: the id list must match `COMMUNITY_PRINTER_IDS` in
 * `api/_lib/communityPrinters.ts` (api/ cannot import from src/). The
 * cross-boundary equality test in `communityPrint.test.ts` guards against drift.
 */

export interface CommunityPrinterOption {
  readonly id: string;
  readonly label: string;
}

/** The sentinel that pairs with the free-text `printerOther` field. */
export const COMMUNITY_PRINTER_OTHER = 'other';

export const COMMUNITY_PRINTERS: readonly CommunityPrinterOption[] = [
  { id: 'bambu-a1', label: 'Bambu Lab A1' },
  { id: 'bambu-a1-mini', label: 'Bambu Lab A1 mini' },
  { id: 'bambu-a2l', label: 'Bambu Lab A2L' },
  { id: 'bambu-p1p', label: 'Bambu Lab P1P' },
  { id: 'bambu-p1s', label: 'Bambu Lab P1S' },
  { id: 'bambu-p2s', label: 'Bambu Lab P2S' },
  { id: 'bambu-x1c', label: 'Bambu Lab X1 Carbon' },
  { id: 'bambu-x2d', label: 'Bambu Lab X2D' },
  { id: 'bambu-h2d', label: 'Bambu Lab H2D / H2C' },
  { id: 'bambu-h2s', label: 'Bambu Lab H2S' },
  { id: 'prusa-mk3s', label: 'Prusa MK3S+' },
  { id: 'prusa-mk4', label: 'Prusa MK4 / MK4S' },
  { id: 'prusa-mini', label: 'Prusa MINI+' },
  { id: 'prusa-xl', label: 'Prusa XL / XL+' },
  { id: 'prusa-core-one', label: 'Prusa CORE One / CORE One+' },
  { id: 'prusa-core-one-l', label: 'Prusa CORE One L / L+' },
  { id: 'creality-ender3', label: 'Creality Ender 3 / Pro / V2' },
  { id: 'creality-ender3-v3', label: 'Creality Ender 3 V3' },
  { id: 'creality-k1', label: 'Creality K1 / K1C / K1 Max' },
  { id: 'creality-k2', label: 'Creality K2 / K2 Pro / K2 Plus' },
  { id: 'creality-hi', label: 'Creality Hi' },
  { id: 'elegoo-neptune4', label: 'Elegoo Neptune 4' },
  { id: 'elegoo-centauri-carbon', label: 'Elegoo Centauri Carbon / Carbon 2' },
  { id: 'elegoo-centauri-2', label: 'Elegoo Centauri 2' },
  { id: 'anycubic-kobra', label: 'Anycubic Kobra' },
  { id: 'sovol-sv06', label: 'Sovol SV06 / SV06 Plus' },
  { id: 'sovol-sv08', label: 'Sovol SV08' },
  { id: 'qidi-plus4', label: 'Qidi Plus4 / Plus5' },
  { id: 'qidi-q2', label: 'Qidi Q1 Pro / Q2' },
  { id: 'snapmaker-u1', label: 'Snapmaker U1' },
  { id: 'flashforge-adventurer-5m', label: 'Flashforge Adventurer 5M / AD5X' },
  { id: 'voron-trident', label: 'Voron Trident' },
  { id: 'voron-24', label: 'Voron 2.4' },
  { id: 'ratrig-vcore', label: 'RatRig V-Core' },
  { id: COMMUNITY_PRINTER_OTHER, label: 'Other' },
] as const;

const PRINTER_LABELS = new Map(COMMUNITY_PRINTERS.map((printer) => [printer.id, printer.label]));

/**
 * Display label for a stored print's printer id. An id retired from the list
 * still renders as itself rather than vanishing, so old records stay readable.
 */
export function printerLabel(id: string): string {
  return PRINTER_LABELS.get(id) ?? id;
}
