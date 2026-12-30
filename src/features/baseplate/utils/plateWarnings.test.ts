import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { DrawerOutline, Layout, StoredBaseplateParams } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { layoutGenerationInput } from './layoutGenerationInput';
import { outerSlotGaps, plateWarnings } from '@/features/baseplate/utils/plateWarnings';
import type { PlateWarningInput } from './plateWarnings';
import { computeBaseplateTiling } from './splitPlanner';

function warningsOf(
  layout: Layout,
  patch: Partial<StoredBaseplateParams> = {},
  extra: Partial<Pick<PlateWarningInput, 'maxPrintHeightMm' | 'format'>> = {}
) {
  const stored = { ...DEFAULT_BASEPLATE_PARAMS, ...patch };
  const input = layoutGenerationInput(layout, stored, 0.4);
  const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
  return plateWarnings({
    layout: { ...layout, baseplateParams: stored },
    stored,
    tiling,
    nozzleSizeMm: 0.4,
    maxPrintHeightMm: extra.maxPrintHeightMm ?? 250,
    format: extra.format,
  });
}

describe('outerSlotGaps', () => {
  const margins = { paddingLeft: mm(12), paddingFront: mm(5) };
  const gapsOf = (
    width: number,
    patch: Partial<StoredBaseplateParams>,
    { shaped = false, stackActive = false } = {}
  ) => {
    const stored: StoredBaseplateParams = {
      ...DEFAULT_BASEPLATE_PARAMS,
      syncWithLayout: false,
      baseplateWidth: gridUnits(width),
      baseplateDepth: gridUnits(4),
      connectorNubs: true,
      connectorStyle: 'snapClip',
      connectorSlotsAllEdges: true,
      ...patch,
    };
    const input = layoutGenerationInput(createTestLayout(), stored, 0.4);
    const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
    return outerSlotGaps(stored, tiling, shaped, stackActive);
  };

  it.each([4, 10])('names the sides with a margin on a plate %i cells wide', (width) => {
    expect(gapsOf(width, {})).toEqual([]);
    expect(gapsOf(width, margins)).toEqual(['paddingLeft', 'paddingFront']);
    expect(gapsOf(width, { ...margins, detachMargins: true })).toEqual(['paddingFront']);
  });

  it('names the shape only on a plate in one piece', () => {
    expect(gapsOf(4, margins, { shaped: true })).toBe('shape');
    expect(gapsOf(10, {}, { shaped: true })).toEqual([]);
  });

  it('has nothing to say while no outer edge takes slots', () => {
    expect(gapsOf(4, { ...margins, connectorStyle: 'puzzle' })).toEqual([]);
    expect(gapsOf(4, { ...margins, connectorNubs: false })).toEqual([]);
    expect(gapsOf(4, margins, { stackActive: true })).toEqual([]);
  });
});

const kinds = (warnings: ReturnType<typeof warningsOf>) => warnings.map((one) => one.kind);

// A U-shaped drawer: its slot is 100 mm wide, so 60 mm of padding on each side folds it.
const uShape: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 300, y: 0 },
    { x: 300, y: 300 },
    { x: 200, y: 300 },
    { x: 200, y: 100 },
    { x: 100, y: 100 },
    { x: 100, y: 300 },
    { x: 0, y: 300 },
  ],
};

describe('plateWarnings', () => {
  it('finds nothing on a default plate', () => {
    expect(warningsOf(createTestLayout())).toEqual([]);
  });

  it('names underside magnets deeper than the plate holds, with the depth that fits', () => {
    const layout = createTestLayout();
    const magnets = (depth: number) => ({
      mountMagnets: { enabled: true, diameter: mm(6.5), depth: mm(depth) },
    });
    const [deep] = warningsOf(layout, magnets(4));
    expect(deep).toMatchObject({ kind: 'mountMagnetsTooDeep', diameterMm: 6.5 });
    expect(deep?.kind === 'mountMagnetsTooDeep' && deep.maxMm).toBeCloseTo(2.8, 6);
    expect(warningsOf(layout, magnets(2.5))).toEqual([]);
    // A stack strips the underside magnets, and the panel hides them.
    const stacked = { stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 } };
    expect(kinds(warningsOf(layout, { ...magnets(4), ...stacked }))).not.toContain(
      'mountMagnetsTooDeep'
    );
  });

  it('names a snap clip on a split low-profile plate too thin for it', () => {
    const layout = createTestLayout({ lowProfileBase: true });
    const clips = { connectorNubs: true, connectorStyle: 'snapClip' as const };
    expect(kinds(warningsOf(layout, clips))).toContain('snapClipTooThin');
    expect(kinds(warningsOf(layout, { ...clips, solidFloor: true }))).not.toContain(
      'snapClipTooThin'
    );
    expect(kinds(warningsOf(createTestLayout(), clips))).not.toContain('snapClipTooThin');
  });

  it('names a snap clip on a thin plate in one piece only while its outer edges take slots', () => {
    const base = createTestLayout({ lowProfileBase: true });
    const small = {
      ...base,
      drawer: { ...base.drawer, width: gridUnits(4), depth: gridUnits(4) },
    };
    const clips = { connectorNubs: true, connectorStyle: 'snapClip' as const };
    const slotted = { ...clips, connectorSlotsAllEdges: true };
    expect(kinds(warningsOf(small, slotted))).toContain('snapClipTooThin');
    expect(kinds(warningsOf(small, clips))).not.toContain('snapClipTooThin');
    expect(kinds(warningsOf(small, { ...slotted, cornerRadius: mm(60) }))).not.toContain(
      'snapClipTooThin'
    );
  });

  it('checks underside magnets with the screw pad that a STEP export prints', () => {
    const base = createTestLayout({ lowProfileBase: true });
    const layout = {
      ...base,
      drawer: { ...base.drawer, width: gridUnits(5), depth: gridUnits(5) },
    };
    const padded = {
      magnetHoles: false,
      solidFloor: false,
      paddingLeft: mm(0),
      paddingRight: mm(0),
      paddingFront: mm(0),
      paddingBack: mm(0),
      screwHoles: { enabled: true, diameter: mm(3.4), headStyle: 'countersink' as const },
      mountMagnets: { enabled: true, diameter: mm(6), depth: mm(3) },
    };
    const stacked = { ...padded, stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) } };
    expect(kinds(warningsOf(layout, stacked, { format: 'step' }))).not.toContain(
      'mountMagnetsTooDeep'
    );
    expect(kinds(warningsOf(layout, { ...padded, screwHoles: undefined }))).toContain(
      'mountMagnetsTooDeep'
    );
  });

  it('checks the clip on the unstacked plate that a STEP export builds', () => {
    const layout = createTestLayout({ lowProfileBase: true });
    const stackedClips = {
      connectorNubs: true,
      connectorStyle: 'snapClip' as const,
      stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
    };
    expect(kinds(warningsOf(layout, stackedClips, { format: 'step' }))).toContain(
      'snapClipTooThin'
    );
    expect(kinds(warningsOf(layout, stackedClips, { format: 'stl' }))).not.toContain(
      'snapClipTooThin'
    );
  });

  it('names a seated key style on a split plate whose seams are one cell long', () => {
    const narrow = createTestLayout({
      drawer: {
        width: gridUnits(12),
        depth: gridUnits(1),
        height: createTestLayout().drawer.height,
      },
    });
    const keys = { connectorNubs: true, connectorStyle: 'dovetailKey' as const };
    expect(kinds(warningsOf(narrow, keys))).toContain('seamsWithoutConnector');
    expect(kinds(warningsOf(narrow, { ...keys, connectorStyle: 'dovetail' }))).not.toContain(
      'seamsWithoutConnector'
    );
  });

  it('names padding that folds a free drawer shape', () => {
    const shaped = createTestLayout({
      drawer: {
        ...createTestLayout().drawer,
        width: gridUnits(7),
        depth: gridUnits(7),
        outline: uShape,
      },
    });
    const padding = (side: number) => ({ paddingLeft: mm(side), paddingRight: mm(side) });
    expect(kinds(warningsOf(shaped, padding(60)))).toContain('shapedPaddingIgnored');
    expect(kinds(warningsOf(shaped, padding(10)))).not.toContain('shapedPaddingIgnored');
    // A plate that does not follow the layout ignores the drawer's shape.
    expect(kinds(warningsOf(shaped, { ...padding(60), syncWithLayout: false }))).not.toContain(
      'shapedPaddingIgnored'
    );
  });

  it('names a vertical stack that stacks nothing, and a plate taller than the build height', () => {
    const small = createTestLayout({
      drawer: { ...createTestLayout().drawer, width: gridUnits(3), depth: gridUnits(3) },
    });
    const stack = { stackPrint: { enabled: true, gapMm: mm(0.2), copies: 1 } };
    expect(warningsOf(small, stack)).toEqual([
      { kind: 'stackPrint', status: 'singlePlate', maxPrintHeightMm: 250 },
    ]);
    expect(warningsOf(small, stack, { maxPrintHeightMm: 2 })).toEqual([
      { kind: 'stackPrint', status: 'plateTooTall', maxPrintHeightMm: 2 },
    ]);
    expect(warningsOf(small, { stackPrint: { ...stack.stackPrint, enabled: false } })).toEqual([]);
  });
});
