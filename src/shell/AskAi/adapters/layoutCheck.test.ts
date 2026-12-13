// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, DesignId } from '@/core/types';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import { useBinBedFit } from '@/features/grid-editor/components/Grid/Bin/useBinBedFit';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { adapterOf } from './index';
import { checkLayoutOnScreen } from './layoutCheck';

const design = (id: string, extra: object = {}): DesignId => {
  upsertRegistryEntry({
    id: designId(id),
    name: id,
    width: 7,
    depth: 7,
    height: 3,
    updatedAt: '2026-12-08T00:00:00.000Z',
    ...extra,
  });
  return designId(id);
};

const placed = (label: string, x: number, size: number, linkedDesignId?: DesignId): Bin =>
  createTestBin({
    id: binId(label),
    label,
    x: gridUnits(x),
    width: gridUnits(size),
    depth: gridUnits(size),
    height: heightUnits(6),
    ...(linkedDesignId === undefined ? {} : { linkedDesignId }),
  });

const leaned = (label: string, x: number, angleDeg: number): Bin => ({
  ...placed(label, x, 6),
  slant: { angleDeg, side: 'back' },
});

describe('checkLayoutOnScreen', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCustomBinsCache();
    resetAllStores();
  });

  it('reads each bin against the print bed as the grid does, with the facts of its design', () => {
    const bins = [
      placed('Free', 0, 7),
      placed('Whole', 7, 7, design('whole', { splitToFitBed: false })),
      placed('Mesh', 14, 7, design('mesh', { kind: 'importedMesh' })),
      placed('Plain', 21, 7, design('plain')),
      placed(
        'Wide',
        28,
        6,
        design('wide', { overhangMm: { left: 3, right: 3, front: 3, back: 3 } })
      ),
      placed('Snug', 34, 6),
      leaned('Lean', 40, 30),
      leaned('Tilt', 46, 2),
    ];
    const layout = createTestLayout({
      drawer: { width: gridUnits(52), depth: gridUnits(8), height: heightUnits(12) },
      printBedSize: mm(256),
      bins,
    });
    useLayoutStore.setState({ layout });

    const onGrid = Object.fromEntries(
      bins.map((bin) => [bin.label, renderHook(() => useBinBedFit(bin)).result.current])
    );
    expect(onGrid).toEqual({
      Free: 'split',
      Whole: 'keptWhole',
      Mesh: 'keptWhole',
      Plain: 'split',
      Wide: 'split',
      Snug: 'fits',
      Lean: 'keptWhole',
      Tilt: 'fits',
    });

    const findings = checkLayoutOnScreen(layout);
    const named = (code: string): string[] =>
      [...(findings.find((found) => found.code === code)?.names ?? [])].sort();
    const fits = (fit: string): string[] =>
      Object.keys(onGrid)
        .filter((label) => onGrid[label] === fit)
        .sort();
    expect(named('binsOverBed')).toEqual(fits('keptWhole'));
    expect(named('binsSplitForBed')).toEqual(fits('split'));
    expect(findings.map((found) => found.code)).toEqual(['binsOverBed', 'binsSplitForBed']);
  });
});

describe('the layout adapter checks a change', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCustomBinsCache();
    resetAllStores();
  });

  const drawer = { width: gridUnits(20), depth: gridUnits(8), height: heightUnits(12) };

  it('runs the checks of the proposed layout, and marks what the live one lacks as added', async () => {
    const big = placed('Big', 0, 7);
    const live = createTestLayout({ drawer, printBedSize: mm(256), bins: [big] });
    const proposed = { ...live, bins: [big, placed('Over', 1, 2), placed('Wide', 8, 7)] };

    const check = await adapterOf('layout').loadLayoutCheck?.();
    if (check === undefined) throw new Error('no change check');
    expect(check(proposed, live)).toEqual({
      findings: [
        expect.objectContaining({ code: 'binsOverlap', names: ['Big', 'Over'], added: true }),
        expect.objectContaining({ code: 'binsSplitForBed', names: ['Big', 'Wide'], added: true }),
      ],
    });
    expect(check(live, live)).toEqual({
      findings: [expect.objectContaining({ code: 'binsSplitForBed', added: false })],
    });
  });

  it('gives an empty list for a clean layout, so the card can say that the checks found nothing', async () => {
    const live = createTestLayout({ drawer, printBedSize: mm(256), bins: [placed('Small', 0, 2)] });
    const check = await adapterOf('layout').loadLayoutCheck?.();
    if (check === undefined) throw new Error('no change check');
    expect(check(live, live)).toEqual({ findings: [] });
  });
});
