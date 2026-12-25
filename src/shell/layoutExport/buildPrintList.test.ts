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

describe('buildPrintList', () => {
  it('lists how many copies of each file to print, most first', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [entry(), entry({ path: 'bins/tray_2x1x3 x4.stl', quantity: 4 })],
      labelSheetPaths: [],
      baseplatePieceCount: null,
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
      baseplatePieceCount: null,
      projectFileName: null,
    });
    expect(text).toContain('2x  bins/Lidded x2.stl (with lid)');
    expect(text).toContain('3x  each piece in bins/Big x3/ (4 pieces)');
  });

  it('prints label sheets and baseplate pieces once each', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [entry()],
      labelSheetPaths: ['labels/label-plates_1.stl', 'labels/label-plates_2.stl'],
      baseplatePieceCount: 4,
      projectFileName: null,
    });
    expect(text).toContain('1x  labels/label-plates_1.stl');
    expect(text).toContain('1x  labels/label-plates_2.stl');
    expect(text).toContain('1x  each piece in baseplate/ (4 pieces)');
  });

  it('names the objects of a project file rather than files on disk', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [entry({ path: 'bins/tray x4.stl', quantity: 4 })],
      labelSheetPaths: [],
      baseplatePieceCount: null,
      projectFileName: 'desk.3mf',
    });
    expect(text).toContain('desk.3mf');
    expect(text).toContain('4x  tray x4');
    expect(text).not.toContain('bins/');
  });

  it('says so when there is nothing to print', () => {
    const text = buildPrintList({
      layoutName: 'Desk',
      bins: [],
      labelSheetPaths: [],
      baseplatePieceCount: null,
      projectFileName: null,
    });
    expect(text).toContain('Nothing to print');
  });
});
