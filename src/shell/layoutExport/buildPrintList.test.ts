import { describe, expect, it } from 'vitest';
import type { ManifestBinEntry } from '@/shell/layoutExport/buildLayoutManifest';
import { buildPrintList } from '@/shell/layoutExport/buildPrintList';

function entry(overrides: Partial<ManifestBinEntry> = {}): ManifestBinEntry {
  return {
    path: 'bins/Box_1x1x6.stl',
    designName: 'Box',
    widthUnits: 1,
    depthUnits: 1,
    heightUnits: 6,
    quantity: 1,
    filamentGrams: 10,
    printTimeMinutes: 30,
    ...overrides,
  };
}

const plates = (count: number): { path: string; copies: number }[] =>
  Array.from({ length: count }, (_, i) => ({ path: `baseplate/plate_A${i + 1}.stl`, copies: 1 }));

describe('buildPrintList', () => {
  it('lists how many copies of each file to print, most first', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [entry(), entry({ path: 'bins/tray_2x1x3 x4.stl', quantity: 4 })],
      labelSheetPaths: [],
      baseplateParts: null,
      projectFileName: null,
    });
    const lines = text.split('\n');
    const tray = lines.findIndex((l) => l.includes('4x  bins/tray_2x1x3 x4.stl'));
    const box = lines.findIndex((l) => l.includes('1x  bins/Box_1x1x6.stl'));
    expect(text).toContain('Desk');
    expect(tray).toBeGreaterThan(-1);
    expect(box).toBeGreaterThan(tray);
    expect(text).toContain('5 bins');
  });

  it('names the companions and the pieces of a split bin', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [
        entry({ path: 'bins/Lidded x2.stl', quantity: 2, companions: ['lid'] }),
        entry({ path: 'bins/Big x3.stl', quantity: 3, splitPieces: 4 }),
      ],
      labelSheetPaths: [],
      baseplateParts: null,
      projectFileName: null,
    });
    expect(text).toContain('2x  bins/Lidded x2.stl (with lid)');
    expect(text).toContain('3x  each piece in bins/Big x3/ (4 pieces)');
  });

  it('says at its line that a bin prints without its floor text', () => {
    const bins = [
      entry({ path: 'bins/Box (Nuts).stl', quantity: 2, floorTextOmitted: true }),
      entry({ path: 'bins/Box (M3).stl' }),
    ];
    const list = (projectFileName: string | null): string[] =>
      buildPrintList({
        layoutName: 'Desk',
        bins,
        labelSheetPaths: [],
        baseplateParts: null,
        projectFileName,
      }).split('\n');
    expect(list(null)).toContain('  2x  bins/Box (Nuts).stl (no room for the floor text)');
    expect(list(null)).toContain('  1x  bins/Box (M3).stl');
    expect(list('desk.3mf')).toContain('  2x  Box (Nuts) (no room for the floor text)');
  });

  it('prints label sheets and baseplate pieces once each', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [entry()],
      labelSheetPaths: ['labels/label-plates_1.stl', 'labels/label-plates_2.stl'],
      baseplateParts: plates(4),
      projectFileName: null,
    });
    expect(text).toContain('1x  labels/label-plates_1.stl');
    expect(text).toContain('1x  labels/label-plates_2.stl');
    expect(text).toContain('1x  each piece in baseplate/ (4 pieces)');
  });

  it('gives a baseplate part its own count when it prints more than once', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [],
      labelSheetPaths: [],
      baseplateParts: [
        ...plates(4),
        { path: 'baseplate/plate_key.stl', copies: 6 },
        { path: 'baseplate/plate_margin-left.stl', copies: 3 },
      ],
      projectFileName: null,
    });
    expect(text).toContain('6x  baseplate/plate_key.stl');
    expect(text).toContain('3x  baseplate/plate_margin-left.stl');
    expect(text).toContain('1x  each other piece in baseplate/ (4 pieces)');
  });

  it('names the objects of a project file rather than files on disk', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [entry({ path: 'bins/tray x4.stl', quantity: 4 })],
      labelSheetPaths: [],
      baseplateParts: [{ path: 'baseplate/plate_key.stl', copies: 6 }],
      projectFileName: 'desk.3mf',
    });
    expect(text).toContain('desk.3mf');
    expect(text).toContain('4x  tray x4');
    expect(text).toContain('6x  plate_key x6');
    expect(text).not.toContain('bins/');
    expect(text).not.toContain('baseplate/');
  });

  it('names the object prefix of a bin with companions or pieces in a project file', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [
        entry({ path: 'bins/Lidded x2.stl', quantity: 2, companions: ['lid'] }),
        entry({ path: 'bins/Big x3.stl', quantity: 3, splitPieces: 4 }),
      ],
      labelSheetPaths: [],
      baseplateParts: null,
      projectFileName: 'desk.3mf',
    });
    expect(text).toContain('2x  each object named "Lidded x2 - …" (with lid)');
    expect(text).toContain('3x  each object named "Big x3 - …" (4 pieces)');
  });

  it('says so when there is nothing to print', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [],
      labelSheetPaths: [],
      baseplateParts: null,
      projectFileName: null,
    });
    expect(text).toContain('Nothing to print');
  });
});
