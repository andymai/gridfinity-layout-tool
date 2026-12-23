export interface PrinterBedPreset {
  readonly id: string;
  readonly brand: string;
  readonly model: string;
  /** Printable X extent from the maker's build volume, not the plate size */
  readonly widthMm: number;
  /** Printable Y extent */
  readonly depthMm: number;
}

export const PRINTER_BED_PRESETS: readonly PrinterBedPreset[] = [
  { id: 'bambu-a1-mini', brand: 'Bambu Lab', model: 'A1 mini', widthMm: 180, depthMm: 180 },
  { id: 'bambu-a1', brand: 'Bambu Lab', model: 'A1', widthMm: 256, depthMm: 256 },
  { id: 'bambu-a2l', brand: 'Bambu Lab', model: 'A2L', widthMm: 330, depthMm: 320 },
  { id: 'bambu-p1s', brand: 'Bambu Lab', model: 'P1S', widthMm: 256, depthMm: 256 },
  { id: 'bambu-p2s', brand: 'Bambu Lab', model: 'P2S', widthMm: 256, depthMm: 256 },
  { id: 'bambu-x1-carbon', brand: 'Bambu Lab', model: 'X1 Carbon', widthMm: 256, depthMm: 256 },
  { id: 'bambu-x2d', brand: 'Bambu Lab', model: 'X2D', widthMm: 256, depthMm: 256 },
  { id: 'bambu-h2d', brand: 'Bambu Lab', model: 'H2D / H2C', widthMm: 325, depthMm: 320 },
  { id: 'bambu-h2s', brand: 'Bambu Lab', model: 'H2S', widthMm: 340, depthMm: 320 },
  { id: 'prusa-mini-plus', brand: 'Prusa', model: 'MINI+', widthMm: 180, depthMm: 180 },
  { id: 'prusa-mk4s', brand: 'Prusa', model: 'MK4S', widthMm: 250, depthMm: 210 },
  {
    id: 'prusa-core-one',
    brand: 'Prusa',
    model: 'CORE One / CORE One+',
    widthMm: 250,
    depthMm: 220,
  },
  {
    id: 'prusa-core-one-l',
    brand: 'Prusa',
    model: 'CORE One L / L+',
    widthMm: 300,
    depthMm: 300,
  },
  { id: 'prusa-xl', brand: 'Prusa', model: 'XL / XL+', widthMm: 360, depthMm: 360 },
  {
    id: 'creality-ender-3-v3-se',
    brand: 'Creality',
    model: 'Ender-3 V3 SE',
    widthMm: 220,
    depthMm: 220,
  },
  { id: 'creality-k1c', brand: 'Creality', model: 'K1C', widthMm: 220, depthMm: 220 },
  { id: 'creality-hi', brand: 'Creality', model: 'Hi', widthMm: 260, depthMm: 260 },
  { id: 'creality-k2', brand: 'Creality', model: 'K2', widthMm: 260, depthMm: 260 },
  { id: 'creality-k1-max', brand: 'Creality', model: 'K1 Max', widthMm: 300, depthMm: 300 },
  { id: 'creality-k2-pro', brand: 'Creality', model: 'K2 Pro', widthMm: 300, depthMm: 300 },
  { id: 'creality-k2-plus', brand: 'Creality', model: 'K2 Plus', widthMm: 350, depthMm: 350 },
  {
    id: 'elegoo-centauri-carbon',
    brand: 'Elegoo',
    model: 'Centauri Carbon / Carbon 2',
    widthMm: 256,
    depthMm: 256,
  },
  { id: 'elegoo-centauri-2', brand: 'Elegoo', model: 'Centauri 2', widthMm: 256, depthMm: 256 },
  {
    id: 'elegoo-neptune-4-pro',
    brand: 'Elegoo',
    model: 'Neptune 4 Pro',
    widthMm: 225,
    depthMm: 225,
  },
  { id: 'anycubic-kobra-3', brand: 'Anycubic', model: 'Kobra 3', widthMm: 250, depthMm: 250 },
  { id: 'anycubic-kobra-s1', brand: 'Anycubic', model: 'Kobra S1', widthMm: 250, depthMm: 250 },
  { id: 'anycubic-kobra-x', brand: 'Anycubic', model: 'Kobra X', widthMm: 260, depthMm: 260 },
  { id: 'qidi-q1-pro', brand: 'Qidi', model: 'Q1 Pro', widthMm: 245, depthMm: 245 },
  { id: 'qidi-q2', brand: 'Qidi', model: 'Q2', widthMm: 270, depthMm: 270 },
  { id: 'qidi-plus4', brand: 'Qidi', model: 'Plus4', widthMm: 305, depthMm: 305 },
  { id: 'qidi-plus5', brand: 'Qidi', model: 'Plus5', widthMm: 320, depthMm: 320 },
  { id: 'snapmaker-u1', brand: 'Snapmaker', model: 'U1', widthMm: 270, depthMm: 270 },
  { id: 'sovol-sv08', brand: 'Sovol', model: 'SV08', widthMm: 350, depthMm: 350 },
  {
    id: 'flashforge-adventurer-5m',
    brand: 'Flashforge',
    model: 'Adventurer 5M / AD5X',
    widthMm: 220,
    depthMm: 220,
  },
];

export function findPrinterBedPreset(id: string): PrinterBedPreset | undefined {
  return PRINTER_BED_PRESETS.find((preset) => preset.id === id);
}

function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function searchWords(query: string): string[] {
  return query
    .split(/\s+/)
    .map(normalizeSearchText)
    .filter((word) => word !== '');
}

/** The printers whose brand and model hold every word, and none for a query without words. */
export function findPrintersByName(
  query: string,
  presets: readonly PrinterBedPreset[]
): PrinterBedPreset[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  return presets.filter((preset) => {
    const name = normalizeSearchText(`${preset.brand} ${preset.model}`);
    return words.every((word) => name.includes(word));
  });
}

export function filterPrinterPresets(
  query: string,
  presets: readonly PrinterBedPreset[]
): PrinterBedPreset[] {
  const words = searchWords(query);
  if (words.length === 0) return [...presets];
  return presets.filter((preset) => {
    const haystack = normalizeSearchText(
      `${preset.brand} ${preset.model} ${preset.widthMm}x${preset.depthMm}`
    );
    return words.every((word) => haystack.includes(word));
  });
}
