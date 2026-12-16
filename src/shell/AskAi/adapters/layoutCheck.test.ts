// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import type { CheckFinding } from '@/agent/contract';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layerId, layoutId, mm } from '@/core/types';
import type { Bin, DesignId, Layout } from '@/core/types';
import { getSlantIssues } from '@/shared/utils/slantRow';
import { fitsDrawer, tightestFit } from '@/shared/utils/drawerFit';
import { layoutCeilingFit } from '@/shared/hooks/useDrawerCeiling';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import { useBinBedFit } from '@/features/grid-editor/components/Grid/Bin/useBinBedFit';
// The shell composition root feeds the registry's split switches to the layout.
import '@/shell/registrations/LinkedRiseRegistration';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { adapterOf } from './index';
import { checkLayoutOnScreen, layoutOnScreen, layoutScreenOf } from './layoutCheck';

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
    // The leaned bins end their rows with no support, and the designs are 3 units tall.
    expect(named('binSlantUnsupported')).toEqual(['Lean', 'Tilt']);
    expect(named('binDesignSizeMismatch')).toEqual(['Mesh', 'Plain', 'Whole', 'Wide']);
    expect(findings.map((found) => found.code)).toEqual([
      'binsOverBed',
      'binsSplitForBed',
      'binSlantUnsupported',
      'binDesignSizeMismatch',
    ]);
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

describe('the warnings that the grid and the bin panel show', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCustomBinsCache();
    resetAllStores();
  });

  const layers = [
    { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
    { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
  ];
  const back = { angleDeg: 45, side: 'back' } as const;
  const at = (label: string, x: number, y: number, extra: Partial<Bin> = {}): Bin =>
    createTestBin({
      id: binId(label),
      label,
      x: gridUnits(x),
      y: gridUnits(y),
      width: gridUnits(2),
      ...extra,
    });
  const named = (findings: readonly CheckFinding[], code: string): string[] =>
    [...(findings.find((found) => found.code === code)?.names ?? [])].sort();
  const tall = { height: heightUnits(6) };

  it('reads each slanted bin and each stacked bin as the grid does', () => {
    const bins = [
      at('Lean', 0, 0, { ...tall, slant: back }),
      at('Wall', 0, 1, tall),
      at('Row', 3, 0, { ...tall, slant: back }),
      at('End', 3, 1, { ...tall, slant: back }),
      at('Past', 6, 7, { ...tall, slant: back }),
      at('Stuck', 9, 7, { ...tall, slant: { ...back, endSupport: true } }),
      at('Under', 12, 0, { width: gridUnits(1) }),
      at('Over', 12, 0, { layerId: layerId('layer2') }),
    ];
    const layout = createTestLayout({
      drawer: { width: gridUnits(14), depth: gridUnits(8), height: heightUnits(12) },
      layers,
      bins,
    });
    expect([...getSlantIssues(layout)]).toEqual([
      [binId('Lean'), 'mismatch'],
      [binId('End'), 'unsupported'],
      [binId('Past'), 'pastDrawer'],
      [binId('Stuck'), 'blocked'],
    ]);

    const findings = checkLayoutOnScreen(layout);
    expect(named(findings, 'binSlantMismatch')).toEqual(['Lean']);
    expect(named(findings, 'binSlantUnsupported')).toEqual(['End']);
    expect(named(findings, 'binSlantPastDrawer')).toEqual(['Past']);
    // Placement refuses a support past the drawer, so only the placement check names it.
    expect(named(findings, 'binOutOfDrawer')).toEqual(['Stuck']);
    expect(named(findings, 'binBaseUnsupported')).toEqual(['Over']);
    expect(findings.map((found) => [found.code, found.severity])).toEqual([
      ['binOutOfDrawer', 'problem'],
      ['binSlantPastDrawer', 'problem'],
      ['binSlantMismatch', 'warning'],
      ['binSlantUnsupported', 'warning'],
      ['binBaseUnsupported', 'warning'],
    ]);
  });

  it('reads each linked bin as the bin panel does', () => {
    design('fit', { width: 2, depth: 1, height: 3 });
    design('big', { width: 3, depth: 1, height: 3 });
    design('half', { width: 1.5, depth: 1, height: 3, fractionalEdgeX: 'start' });
    const layout = createTestLayout({
      bins: [
        at('Fit', 0, 0, { linkedDesignId: designId('fit') }),
        at('Gone', 0, 2, { linkedDesignId: designId('gone') }),
        at('Small', 0, 4, { linkedDesignId: designId('big') }),
        // On the cell boundary, the half cell is at the end, not at the start.
        at('Half', 4, 0, { width: gridUnits(1.5), linkedDesignId: designId('half') }),
      ],
    });

    const findings = checkLayoutOnScreen(layout);
    expect(named(findings, 'binDesignDeleted')).toEqual(['Gone']);
    expect(named(findings, 'binDesignSizeMismatch')).toEqual(['Small']);
    expect(named(findings, 'binDesignEdgeMismatch')).toEqual(['Half']);
    expect(findings.map((found) => found.code)).toEqual([
      'binDesignDeleted',
      'binDesignSizeMismatch',
      'binDesignEdgeMismatch',
    ]);
  });

  it('marks a warning that a change adds, for the card', async () => {
    design('fit', { width: 2, depth: 1, height: 3 });
    const live = createTestLayout({ bins: [at('Fit', 0, 0, { linkedDesignId: designId('fit') })] });
    const proposed = {
      ...live,
      bins: [at('Fit', 0, 0, { width: gridUnits(3), linkedDesignId: designId('fit') })],
    };
    const check = await adapterOf('layout').loadLayoutCheck?.();
    if (check === undefined) throw new Error('no change check');
    expect(check(proposed, live)).toEqual({
      findings: [
        expect.objectContaining({ code: 'binDesignSizeMismatch', names: ['Fit'], added: true }),
      ],
    });
  });

  it('gives the screen of a layout of the reader, and none while a plan or a shared layout shows', () => {
    const layout = createTestLayout({
      bins: [at('Gone', 0, 0, { linkedDesignId: designId('gone') })],
    });
    const screen = layoutScreenOf(layoutId('desk'), layout);
    expect(screen).toEqual({
      findings: [expect.objectContaining({ code: 'binDesignDeleted', names: ['Gone'] })],
    });
    expect(layoutOnScreen(screen)).toBe('warnings');
    expect(layoutScreenOf(SHARED_PREVIEW_ID, layout)).toBeNull();
    expect(layoutScreenOf(null, layout)).toBeNull();

    const clean = layoutScreenOf(layoutId('desk'), createTestLayout({ bins: [] }));
    expect(clean).toEqual({ findings: [] });
    expect(layoutOnScreen(clean)).toBeUndefined();
    expect(layoutOnScreen(null)).toBeUndefined();
  });

  it('reads the measured drawer, the heights and the steep slants as the panels do', () => {
    const layout = createTestLayout({
      drawer: {
        width: gridUnits(6),
        depth: gridUnits(4),
        height: heightUnits(12),
        measuredMm: { width: 246, depth: 170, height: 40 },
      },
      bins: [
        at('Short', 0, 0, { height: heightUnits(2) }),
        at('Tower', 2, 0, { height: heightUnits(6) }),
        at('Odd', 4, 0, { height: heightUnits(2.5) }),
        at('Steep', 0, 2, { height: heightUnits(2), slant: { angleDeg: 50, side: 'front' } }),
      ],
    });
    const fit = layoutCeilingFit(layout, loadRegistry());
    const highest = Math.max(...(fit?.overflowing ?? []).map((one) => one.overflowMm));

    const findings = checkLayoutOnScreen(layout);
    // The grid is 6 x 42 = 252 mm wide and 168 mm deep, so 6 mm passes the drawer.
    expect(findings.find((found) => found.code === 'gridOverDrawer')).toEqual({
      code: 'gridOverDrawer',
      severity: 'problem',
      mm: 6,
    });
    expect(named(findings, 'binOverCeiling')).toEqual(
      (fit?.overflowing ?? []).map((one) => one.binId as string).sort()
    );
    expect(named(findings, 'binOverCeiling')).toContain('Tower');
    expect(named(findings, 'binOverCeiling')).not.toContain('Short');
    expect(findings.find((found) => found.code === 'binOverCeiling')?.mm).toBe(
      Math.round(highest * 10) / 10
    );
    expect(named(findings, 'binHeightNonStandard')).toEqual(['Odd']);
    expect(named(findings, 'binSlantSteep')).toEqual(['Steep']);
  });

  it('marks a measured overflow that a change makes larger as added, and one that it keeps as not', async () => {
    const measured = { width: 246, depth: 170, height: 40 };
    const live = createTestLayout({
      drawer: {
        width: gridUnits(6),
        depth: gridUnits(4),
        height: heightUnits(12),
        measuredMm: measured,
      },
      bins: [at('Tower', 0, 0, { height: heightUnits(6) })],
    });
    const check = await adapterOf('layout').loadLayoutCheck?.();
    if (check === undefined) throw new Error('no change check');
    const added = (proposed: Layout): Record<string, boolean> =>
      Object.fromEntries(
        (check(proposed, live).findings ?? []).map((one) => [one.code, one.added])
      );

    expect(
      added({ ...live, bins: [at('Tower', 0, 0, { height: heightUnits(6) }), at('Low', 3, 0)] })
    ).toMatchObject({
      gridOverDrawer: false,
      binOverCeiling: false,
    });
    expect(added({ ...live, bins: [at('Tower', 0, 0, { height: heightUnits(7) })] })).toMatchObject(
      {
        gridOverDrawer: false,
        binOverCeiling: true,
      }
    );
    expect(added({ ...live, drawer: { ...live.drawer, width: gridUnits(7) } })).toMatchObject({
      gridOverDrawer: true,
      binOverCeiling: false,
    });
  });

  it('reads a drawer that no grid fits as the drawer panel does, in either half-grid mode', () => {
    // Half a unit is 21 mm, and the drawer is 0.03 mm short of it: under the overflow's 0.05 mm noise.
    const layout = createTestLayout({
      drawer: {
        width: gridUnits(0.5),
        depth: gridUnits(1),
        height: heightUnits(12),
        measuredMm: { width: 20.97, depth: 60 },
      },
      bins: [],
    });
    expect(checkLayoutOnScreen(layout)).toEqual([
      { code: 'gridOverDrawer', severity: 'problem', key: 'noGridFits' },
    ]);
    for (let mm = 15; mm <= 50; mm += 0.01) {
      const measured = { width: mm, depth: 100 };
      expect(fitsDrawer(tightestFit(measured, 42, 42, false))).toBe(
        fitsDrawer(tightestFit(measured, 42, 42, true))
      );
    }
  });

  it('checks a layout once until the layout or the designs change', () => {
    const layout = createTestLayout({
      bins: [at('Gone', 0, 0, { linkedDesignId: designId('gone') })],
    });
    const first = layoutScreenOf(layoutId('desk'), layout);
    expect(layoutScreenOf(layoutId('desk'), layout)).toBe(first);
    expect(layoutScreenOf(layoutId('desk'), { ...layout })).not.toBe(first);
    expect(layoutScreenOf(layoutId('other'), layout)).not.toBe(first);

    design('gone', { width: 2, depth: 1, height: 3 });
    const after = layoutScreenOf(layoutId('other'), layout);
    expect(after?.findings.map((found) => found.code)).not.toContain('binDesignDeleted');
  });

  it('gives no screen when a check throws, so the question still goes', () => {
    const broken = { ...createTestLayout(), bins: null } as unknown as Layout;
    expect(layoutScreenOf(layoutId('desk'), broken)).toBeNull();
  });
});
