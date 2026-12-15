import { describe, it, expect } from 'vitest';
import { CONSTRAINTS } from '@/core/constants';
import {
  PRINTER_BED_PRESETS,
  filterPrinterPresets,
  findPrinterBedPreset,
} from '@/shared/printSettings/printerBedPresets';

const idsFor = (query: string): string[] =>
  filterPrinterPresets(query, PRINTER_BED_PRESETS).map((preset) => preset.id);

describe('filterPrinterPresets', () => {
  it('finds a printer by its model, with or without the brand', () => {
    expect(idsFor('x2d')).toEqual(['bambu-x2d']);
    expect(idsFor('Bambu X2D')).toEqual(['bambu-x2d']);
  });

  it('ignores spaces, hyphens and slashes in the printer name', () => {
    expect(idsFor('x1c')).toEqual(['bambu-x1-carbon']);
    expect(idsFor('h2c')).toEqual(['bambu-h2d']);
    expect(idsFor('ender3')).toEqual(['creality-ender-3-v3-se']);
  });

  it('finds every printer with a bed size', () => {
    const expected = PRINTER_BED_PRESETS.filter(
      (preset) => preset.widthMm === 256 || preset.depthMm === 256
    ).map((preset) => preset.id);
    expect(expected.length).toBeGreaterThan(1);
    expect(idsFor('256')).toEqual(expected);
  });

  it('returns every printer in table order for a blank query', () => {
    expect(filterPrinterPresets('   ', PRINTER_BED_PRESETS)).toEqual(PRINTER_BED_PRESETS);
    expect(filterPrinterPresets('', PRINTER_BED_PRESETS)).toEqual(PRINTER_BED_PRESETS);
  });

  it('returns nothing when no printer matches', () => {
    expect(idsFor('zzz')).toEqual([]);
  });
});

describe('PRINTER_BED_PRESETS', () => {
  it('gives every printer a unique id', () => {
    const ids = PRINTER_BED_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every bed inside the range the bed input accepts', () => {
    for (const preset of PRINTER_BED_PRESETS) {
      for (const mm of [preset.widthMm, preset.depthMm]) {
        expect(Number.isInteger(mm)).toBe(true);
        expect(mm).toBeGreaterThanOrEqual(CONSTRAINTS.PRINT_BED_MM_MIN);
        expect(mm).toBeLessThanOrEqual(CONSTRAINTS.PRINT_BED_MM_MAX);
      }
    }
  });

  it('lists each brand in one run, so the picker shows one group per brand', () => {
    const runs = PRINTER_BED_PRESETS.map((preset) => preset.brand).filter(
      (brand, index, brands) => index === 0 || brand !== brands[index - 1]
    );
    expect(new Set(runs).size).toBe(runs.length);
  });
});

describe('findPrinterBedPreset', () => {
  it('finds a printer by id', () => {
    const [first] = PRINTER_BED_PRESETS;
    expect(first).toBeDefined();
    if (!first) return;
    expect(findPrinterBedPreset(first.id)).toBe(first);
  });

  it('returns undefined for an unknown id', () => {
    expect(findPrinterBedPreset('not-a-printer')).toBeUndefined();
  });

  it('gives each printer added in 2026 the bed size from its maker', () => {
    const expected = [
      { id: 'bambu-a2l', model: 'A2L', widthMm: 330, depthMm: 320 },
      { id: 'bambu-x2d', model: 'X2D', widthMm: 256, depthMm: 256 },
      { id: 'bambu-h2d', model: 'H2D / H2C', widthMm: 325, depthMm: 320 },
      { id: 'prusa-core-one', model: 'CORE One / CORE One+', widthMm: 250, depthMm: 220 },
      { id: 'prusa-core-one-l', model: 'CORE One L / L+', widthMm: 300, depthMm: 300 },
      { id: 'prusa-xl', model: 'XL / XL+', widthMm: 360, depthMm: 360 },
      { id: 'creality-hi', model: 'Hi', widthMm: 260, depthMm: 260 },
      { id: 'creality-k2', model: 'K2', widthMm: 260, depthMm: 260 },
      { id: 'creality-k2-pro', model: 'K2 Pro', widthMm: 300, depthMm: 300 },
      {
        id: 'elegoo-centauri-carbon',
        model: 'Centauri Carbon / Carbon 2',
        widthMm: 256,
        depthMm: 256,
      },
      { id: 'elegoo-centauri-2', model: 'Centauri 2', widthMm: 256, depthMm: 256 },
      { id: 'anycubic-kobra-x', model: 'Kobra X', widthMm: 260, depthMm: 260 },
      { id: 'qidi-q2', model: 'Q2', widthMm: 270, depthMm: 270 },
      { id: 'qidi-plus5', model: 'Plus5', widthMm: 320, depthMm: 320 },
      { id: 'snapmaker-u1', model: 'U1', widthMm: 270, depthMm: 270 },
      { id: 'sovol-sv08', model: 'SV08', widthMm: 350, depthMm: 350 },
      {
        id: 'flashforge-adventurer-5m',
        model: 'Adventurer 5M / AD5X',
        widthMm: 220,
        depthMm: 220,
      },
    ];
    for (const printer of expected) {
      const preset = findPrinterBedPreset(printer.id);
      expect(preset).toBeDefined();
      expect({
        id: preset?.id,
        model: preset?.model,
        widthMm: preset?.widthMm,
        depthMm: preset?.depthMm,
      }).toEqual(printer);
    }
  });
});
