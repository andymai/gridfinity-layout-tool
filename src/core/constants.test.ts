import { describe, it, expect } from 'vitest';
import {
  calcBedCapacityForBin,
  keepWholeCapacity,
  calcMaxGridUnits,
  pickBedOrientation,
  generateId,
  createDefaultLayout,
  createLayoutWithSettings,
  DEFAULT_CATEGORIES,
  STAGING_ID,
  DEFAULT_CATEGORY_COLOR,
  getBaseCellSize,
  getCellSizeY,
  BREAKPOINTS,
  getDefaultDrawerSize,
  CONSTRAINTS,
  maxLayerHeight,
  wholeLayerHeight,
} from '@/core/constants';
import {
  CORNER_RADIUS_MAX_MM,
  DEFAULT_BASEPLATE_PARAMS,
  migrateBaseplateParams,
  MOUNT_MAGNET_DEFAULT_DEPTH_MM,
  MOUNT_MAGNET_MAX_DIAMETER_MM,
  SOLID_FLOOR_MIN_MM,
  SOLID_FLOOR_MAX_MM,
} from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import { PADDING_MAX } from '@/shared/utils/computeAnchoredPaddings';
import { GRID_PITCH_MM_MAX } from '@/shared/utils/drawerOutline';
import type { StoredBaseplateParams } from '@/core/types';

describe('calcMaxGridUnits', () => {
  it('calculates max units for typical print bed', () => {
    // 256mm bed, 42mm grid
    // N ≤ 256 / 42 = 6.09 → 6 (bin size = 252mm fits on 256mm bed)
    expect(calcMaxGridUnits(256, 42)).toEqual({ width: 6, depth: 6 });
  });

  it('returns 1 for small print bed', () => {
    // 40mm bed can only fit 1 unit of 42mm grid (clamped to minimum)
    expect(calcMaxGridUnits(40, 42)).toEqual({ width: 1, depth: 1 });
  });

  it('calculates correctly for large print bed', () => {
    // 300mm bed, 42mm grid
    // N ≤ 300 / 42 = 7.14 → 7 (bin size = 294mm fits on 300mm bed)
    expect(calcMaxGridUnits(300, 42)).toEqual({ width: 7, depth: 7 });
  });

  it('handles exact fit scenarios', () => {
    // 126mm bed fits exactly 3 units: 3 * 42 = 126mm
    expect(calcMaxGridUnits(126, 42)).toEqual({ width: 3, depth: 3 });
    // 125mm bed: floor(125/42 * 2) / 2 = 2.5 (2.5 * 42 = 105mm fits on 125mm bed)
    expect(calcMaxGridUnits(125, 42)).toEqual({ width: 2.5, depth: 2.5 });
  });

  it('handles small grid units', () => {
    // 256mm bed, 20mm grid
    // N ≤ 256 / 20 = 12.8 → 12.5 (bin size = 250mm fits on 256mm bed)
    expect(calcMaxGridUnits(256, 20)).toEqual({ width: 12.5, depth: 12.5 });
  });

  it('never returns less than 1', () => {
    // Even impossible scenarios return at least 1
    expect(calcMaxGridUnits(1, 100)).toEqual({ width: 1, depth: 1 });
  });

  it('supports asymmetric print bed', () => {
    // 256mm wide × 210mm deep bed, 42mm grid
    expect(calcMaxGridUnits(256, 42, 210)).toEqual({ width: 6, depth: 5 });
  });

  it('uses width for depth when depth is omitted', () => {
    expect(calcMaxGridUnits(300, 42)).toEqual({ width: 7, depth: 7 });
    expect(calcMaxGridUnits(300, 42, undefined)).toEqual({ width: 7, depth: 7 });
  });

  it('floors to half-unit increments for half-bin mode support', () => {
    // 280mm bed, 42mm grid: 280/42 = 6.667 → 6.5
    // A 6.5-unit bin = 273mm fits on 280mm bed
    expect(calcMaxGridUnits(280, 42)).toEqual({ width: 6.5, depth: 6.5 });
  });

  it('handles non-standard grid unit (25mm) with 300mm bed', () => {
    // 300mm bed, 25mm grid: 300/25 = 12 exactly
    expect(calcMaxGridUnits(300, 25)).toEqual({ width: 12, depth: 12 });
  });

  it('allows half-unit bins that fit in mm but not in whole units', () => {
    // 313mm bed, 25mm grid: 313/25 = 12.52 → 12.5
    // A 12.5-unit bin = 312.5mm fits on 313mm bed
    expect(calcMaxGridUnits(313, 25)).toEqual({ width: 12.5, depth: 12.5 });
    // A 13-unit bin = 325mm does NOT fit, so max should be 12.5
    expect(calcMaxGridUnits(313, 25).width).toBeLessThan(13);
  });
});

describe('pickBedOrientation', () => {
  const bed = { width: 6, depth: 5 };
  const turned = { width: 5, depth: 6 };

  it('keeps the given orientation when the bin fits as it lies', () => {
    expect(pickBedOrientation(6, 5, bed, turned)).toEqual(bed);
    expect(pickBedOrientation(3, 3, bed, turned)).toEqual(bed);
  });

  it('turns the bed when the bin only fits across it', () => {
    expect(pickBedOrientation(5, 6, bed, turned)).toEqual(turned);
  });

  it('picks the orientation that cuts fewer pieces when neither fits', () => {
    expect(pickBedOrientation(10, 5, bed, turned)).toEqual(bed);
    expect(pickBedOrientation(4, 12, bed, turned)).toEqual(turned);
  });

  it('keeps the given orientation on a tie', () => {
    expect(pickBedOrientation(7, 7, bed, turned)).toEqual(bed);
  });
});

describe('calcBedCapacityForBin', () => {
  it('reads a bin that fits the bed turned as fitting', () => {
    const cap = calcBedCapacityForBin(5, 6, 256, 42, 210);
    expect(cap).toEqual({ width: 5, depth: 6 });
    expect(5 > cap.width || 6 > cap.depth).toBe(false);
  });

  it('keeps the bed as given when the bin fits that way', () => {
    expect(calcBedCapacityForBin(6, 5, 256, 42, 210)).toEqual({ width: 6, depth: 5 });
  });

  it('never turns a square bed', () => {
    expect(calcBedCapacityForBin(7, 3, 168, 42)).toEqual({ width: 4, depth: 4 });
  });

  it('turns a non-square grid pitch with the bin, not with the bed', () => {
    // 42mm along X, 21mm along Y. Turned, the width axis still counts in 42s
    // against the 210mm bed depth (5), and the depth axis in 21s against 256 (12).
    expect(calcBedCapacityForBin(5, 11, 256, 42, 210, 21)).toEqual({ width: 5, depth: 12 });
  });

  it('reads a long bin that fits only lying diagonally as fitting', () => {
    // 63 x 294mm overruns 256mm both ways round; across the diagonal it spans 252mm.
    const cap = calcBedCapacityForBin(1.5, 7, 256, 42);
    expect(cap).toEqual({ width: 1.5, depth: 7, diagonal: true });
  });

  it('measures the diagonal in the Y pitch of a non-square grid', () => {
    // 2 x 42 by 12 x 21 is 84 x 252mm: square-on on 256. At 22mm in Y, 264mm
    // overruns, yet still fits diagonally; at 42mm in Y, 504mm fits no way.
    expect(calcBedCapacityForBin(2, 12, 256, 42, 256, 21).diagonal).toBeUndefined();
    expect(calcBedCapacityForBin(2, 12, 256, 42, 256, 22).diagonal).toBe(true);
    expect(calcBedCapacityForBin(2, 12, 256, 42, 256, 42).diagonal).toBeUndefined();
  });

  it('charges an overhang against the diagonal', () => {
    // 63 + 294 = 357mm of sides fits 256 * sqrt(2) = 362mm; 6mm more does not.
    expect(calcBedCapacityForBin(1.5, 7, 256, 42, 256, 42, { width: 0, depth: 5 }).diagonal).toBe(
      true
    );
    expect(calcBedCapacityForBin(1.5, 7, 256, 42, 256, 42, { width: 0, depth: 6 })).toEqual({
      width: 6,
      depth: 6,
    });
  });

  it('charges an overhang across the width the same way', () => {
    expect(calcBedCapacityForBin(7, 1.5, 256, 42, 256, 42, { width: 5, depth: 0 }).diagonal).toBe(
      true
    );
    expect(
      calcBedCapacityForBin(7, 1.5, 256, 42, 256, 42, { width: 6, depth: 0 }).diagonal
    ).toBeUndefined();
  });

  it('keeps the cut capacity for a bin too big even diagonally', () => {
    expect(calcBedCapacityForBin(1.5, 8, 256, 42)).toEqual({ width: 6, depth: 6 });
  });
});

describe('keepWholeCapacity', () => {
  it('reads a bin larger than the bed as its own size, keeping the cut it skips', () => {
    const cut = calcBedCapacityForBin(8, 4, 256, 42);
    expect(keepWholeCapacity(8, 4, cut)).toEqual({
      width: 8,
      depth: 4,
      keptWhole: { width: 6, depth: 6 },
    });
  });

  it('leaves a bin that fits as it was', () => {
    const fits = calcBedCapacityForBin(4, 4, 256, 42);
    expect(keepWholeCapacity(4, 4, fits)).toBe(fits);
    const diagonal = calcBedCapacityForBin(1.5, 7, 256, 42);
    expect(keepWholeCapacity(1.5, 7, diagonal)).toBe(diagonal);
  });
});

describe('generateId', () => {
  it('generates unique IDs', () => {
    const id1 = generateId();
    const id2 = generateId();
    expect(id1).not.toBe(id2);
  });

  it('generates valid string format', () => {
    const id = generateId();
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
    expect(id).toContain('-');
  });
});

describe('wholeLayerHeight', () => {
  it.each([
    ['rounds a fraction', 3.5, 12, 4],
    ['caps at the whole units under a fractional drawer', 12, 80 / 7, 11],
    ['keeps the unit that a drawer reaches by float division', 12, 84 / 7 - 1e-9, 12],
    ['keeps the smallest layer', 0, 12, CONSTRAINTS.MIN_LAYER_HEIGHT],
    ['keeps the smallest layer under a drawer lower than it', 5, 0.5, CONSTRAINTS.MIN_LAYER_HEIGHT],
  ])('%s', (_case, requested, drawerHeight, expected) => {
    expect(wholeLayerHeight(requested, drawerHeight)).toBe(expected);
  });

  it('agrees with the tallest layer that fits', () => {
    expect(maxLayerHeight(80 / 7)).toBe(11);
  });
});

describe('createDefaultLayout', () => {
  it('creates a valid default layout', () => {
    const layout = createDefaultLayout();
    expect(layout.version).toBe('1.0');
    expect(layout.name).toBe('Untitled layout');
    expect(layout.drawer.width).toBe(10);
    expect(layout.drawer.depth).toBe(8);
    expect(layout.drawer.height).toBe(12);
  });

  it('includes default categories', () => {
    const layout = createDefaultLayout();
    expect(layout.categories).toHaveLength(5);
    expect(layout.categories[0].name).toBe('Coral');
  });

  it('starts with one layer', () => {
    const layout = createDefaultLayout();
    expect(layout.layers).toHaveLength(1);
    expect(layout.layers[0].name).toBe('Layer 1');
    expect(layout.layers[0].height).toBe(3);
  });

  it('starts with no bins', () => {
    const layout = createDefaultLayout();
    expect(layout.bins).toHaveLength(0);
  });
});

describe('createLayoutWithSettings', () => {
  it.each([
    ['a default layer above a drawer of a fractional height', 80 / 7, 12, 11],
    ['a fractional default layer', 12, 3.5, 4],
  ])('gives the first layer whole units for %s', (_case, drawerHeight, layerHeight, expected) => {
    const layout = createLayoutWithSettings({
      defaultDrawerWidth: 10,
      defaultDrawerDepth: 8,
      defaultDrawerHeight: drawerHeight,
      defaultLayerHeight: layerHeight,
      defaultPrintBedSize: 256,
      defaultGridUnitMm: 42,
      defaultHeightUnitMm: 7,
      defaultCategories: null,
    });

    expect(layout.layers[0].height).toBe(expected);
  });

  it('raises a stored default drawer height to the smallest height', () => {
    const layout = createLayoutWithSettings({
      defaultDrawerWidth: 10,
      defaultDrawerDepth: 8,
      defaultDrawerHeight: 1,
      defaultLayerHeight: 3,
      defaultPrintBedSize: 256,
      defaultGridUnitMm: 42,
      defaultHeightUnitMm: 7,
      defaultCategories: null,
    });

    expect(layout.drawer.height).toBe(CONSTRAINTS.MIN_LAYER_HEIGHT);
    expect(layout.layers[0].height).toBe(CONSTRAINTS.MIN_LAYER_HEIGHT);
  });

  it('creates a layout using provided settings', () => {
    const settings = {
      defaultDrawerWidth: 20,
      defaultDrawerDepth: 15,
      defaultDrawerHeight: 10,
      defaultLayerHeight: 5,
      defaultPrintBedSize: 300,
      defaultGridUnitMm: 50,
      defaultHeightUnitMm: 10,
      defaultCategories: null,
    };

    const layout = createLayoutWithSettings(settings);

    expect(layout.drawer.width).toBe(20);
    expect(layout.drawer.depth).toBe(15);
    expect(layout.drawer.height).toBe(10);
    expect(layout.printBedSize).toBe(300);
    expect(layout.gridUnitMm).toBe(50);
    expect(layout.heightUnitMm).toBe(10);
  });

  it('includes default categories regardless of settings', () => {
    const settings = {
      defaultDrawerWidth: 20,
      defaultDrawerDepth: 15,
      defaultDrawerHeight: 10,
      defaultLayerHeight: 5,
      defaultPrintBedSize: 300,
      defaultGridUnitMm: 50,
      defaultHeightUnitMm: 10,
      defaultCategories: null,
    };

    const layout = createLayoutWithSettings(settings);

    expect(layout.categories).toHaveLength(5);
    expect(layout.categories[0].name).toBe('Coral');
  });

  it('starts with one layer', () => {
    const settings = {
      defaultDrawerWidth: 20,
      defaultDrawerDepth: 15,
      defaultDrawerHeight: 10,
      defaultLayerHeight: 5,
      defaultPrintBedSize: 300,
      defaultGridUnitMm: 50,
      defaultHeightUnitMm: 10,
      defaultCategories: null,
    };

    const layout = createLayoutWithSettings(settings);

    expect(layout.layers).toHaveLength(1);
    expect(layout.layers[0].name).toBe('Layer 1');
  });

  it('uses defaultLayerHeight for initial layer', () => {
    const settings = {
      defaultDrawerWidth: 20,
      defaultDrawerDepth: 15,
      defaultDrawerHeight: 20,
      defaultLayerHeight: 5,
      defaultPrintBedSize: 300,
      defaultGridUnitMm: 50,
      defaultHeightUnitMm: 10,
      defaultCategories: null,
    };

    const layout = createLayoutWithSettings(settings);

    expect(layout.layers).toHaveLength(1);
    expect(layout.layers[0].height).toBe(5);
  });

  it('clamps initial layer height to drawer height', () => {
    const settings = {
      defaultDrawerWidth: 20,
      defaultDrawerDepth: 15,
      defaultDrawerHeight: 4, // Drawer height is 4
      defaultLayerHeight: 10, // But default is 10
      defaultPrintBedSize: 300,
      defaultGridUnitMm: 50,
      defaultHeightUnitMm: 10,
      defaultCategories: null,
    };

    const layout = createLayoutWithSettings(settings);

    // Should be clamped to drawer height
    expect(layout.layers[0].height).toBe(4);
  });

  it('starts with no bins', () => {
    const settings = {
      defaultDrawerWidth: 20,
      defaultDrawerDepth: 15,
      defaultDrawerHeight: 10,
      defaultLayerHeight: 5,
      defaultPrintBedSize: 300,
      defaultGridUnitMm: 50,
      defaultHeightUnitMm: 10,
      defaultCategories: null,
    };

    const layout = createLayoutWithSettings(settings);

    expect(layout.bins).toHaveLength(0);
  });
});

describe('constants', () => {
  it('exports STAGING_ID', () => {
    expect(STAGING_ID).toBe('__staging__');
  });

  it('exports DEFAULT_CATEGORY_COLOR', () => {
    expect(DEFAULT_CATEGORY_COLOR).toBe('#6b7280');
  });

  it('exports DEFAULT_CATEGORIES with correct colors', () => {
    expect(DEFAULT_CATEGORIES).toHaveLength(5);
    expect(DEFAULT_CATEGORIES.find((c) => c.id === 'coral')?.color).toBe('#f87171');
  });
});

describe('getBaseCellSize', () => {
  it('returns 28 for tiny phones (< 375px)', () => {
    expect(getBaseCellSize(320)).toBe(28);
    expect(getBaseCellSize(374)).toBe(28);
  });

  it('returns 32 for mobile devices (375px - 767px)', () => {
    expect(getBaseCellSize(375)).toBe(32);
    expect(getBaseCellSize(640)).toBe(32);
    expect(getBaseCellSize(767)).toBe(32);
  });

  it('returns 36 for tablets (768px - 899px)', () => {
    expect(getBaseCellSize(768)).toBe(36);
    expect(getBaseCellSize(850)).toBe(36);
    expect(getBaseCellSize(899)).toBe(36);
  });

  it('returns 32 for desktop (>= 900px)', () => {
    expect(getBaseCellSize(900)).toBe(32);
    expect(getBaseCellSize(1280)).toBe(32);
    expect(getBaseCellSize(1920)).toBe(32);
  });

  it('uses BREAKPOINTS constants correctly', () => {
    // Just below TINY_PHONE threshold
    expect(getBaseCellSize(BREAKPOINTS.TINY_PHONE - 1)).toBe(28);
    // Just below MD threshold
    expect(getBaseCellSize(BREAKPOINTS.MD - 1)).toBe(32);
    // Just below LG threshold
    expect(getBaseCellSize(BREAKPOINTS.LG - 1)).toBe(36);
    // At LG threshold
    expect(getBaseCellSize(BREAKPOINTS.LG)).toBe(32);
  });
});

describe('getCellSizeY', () => {
  it('returns the X cell size unchanged for a square grid', () => {
    expect(getCellSizeY(32, 42, 42)).toBe(32);
  });

  it('scales the row size by the pitch ratio for a non-square grid', () => {
    // 42×21 → rows are half as tall.
    expect(getCellSizeY(32, 42, 21)).toBe(16);
    // 42×22 → round(32 * 22/42) = round(16.76) = 17.
    expect(getCellSizeY(32, 42, 22)).toBe(17);
  });

  it('floors at 1px so an extreme ratio never collapses the row (#2704)', () => {
    // 200×1 → round(32/200) = 0, clamped to 1 so the CSS row and pointer math survive.
    expect(getCellSizeY(32, 200, 1)).toBe(1);
  });

  it('guards a non-positive X pitch against divide-by-zero', () => {
    expect(getCellSizeY(32, 0, 22)).toBe(32);
  });
});

describe('migrateBaseplateParams', () => {
  it('preserves eco plate mode only for boolean stored values', () => {
    const base = { ...DEFAULT_BASEPLATE_PARAMS };
    expect(migrateBaseplateParams({ ...base, ecoPlate: true }).ecoPlate).toBe(true);
    expect(migrateBaseplateParams({ ...base, ecoPlate: 'true' }).ecoPlate).toBeUndefined();
  });

  it('keeps crush ribs and the chamfered mouth through a reload', () => {
    const base = { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true };
    const result = migrateBaseplateParams({ ...base, magnetCrushRibs: true, magnetChamfer: true });
    expect(result.magnetCrushRibs).toBe(true);
    expect(result.magnetChamfer).toBe(true);
    expect(migrateBaseplateParams(base)).not.toHaveProperty('magnetCrushRibs');
    expect(migrateBaseplateParams(base)).not.toHaveProperty('magnetChamfer');
    const malformed = migrateBaseplateParams({
      ...base,
      magnetCrushRibs: 'true',
      magnetChamfer: 1,
    });
    expect(malformed).not.toHaveProperty('magnetCrushRibs');
    expect(malformed).not.toHaveProperty('magnetChamfer');
  });

  it('carries every stored field through a reload', () => {
    // Typed Required so a new StoredBaseplateParams field fails typecheck here
    // until it is added, and then fails the assertion until the migration
    // names it: a field the migration does not name is lost on every load.
    const stored: Required<StoredBaseplateParams> = {
      magnetHoles: true,
      magnetDiameter: mm(6.5),
      magnetClearance: mm(0.35),
      magnetDepth: mm(2),
      magnetCrushRibs: true,
      magnetChamfer: true,
      magnetPopOutHoles: true,
      paddingLeft: mm(1),
      paddingRight: mm(2),
      paddingFront: mm(3),
      paddingBack: mm(4),
      paddingAnchor: 'c',
      overTile: true,
      overTileHalfGrid: true,
      overTileHalfGridSolidLeftover: true,
      wholeCellsOnly: true,
      connectorNubs: true,
      lightweight: true,
      ecoPlate: true,
      solidFloor: true,
      solidFloorThickness: mm(1.2),
      syncWithLayout: false,
      baseplateWidth: gridUnits(5),
      baseplateDepth: gridUnits(4),
      invertDovetails: true,
      preferIdenticalPieces: true,
      connectorStyle: 'puzzle',
      connectorSlotsAllEdges: true,
      connectorFitOffset: 0.1,
      cornerRadius: mm(4),
      cornerRadii: { tl: mm(1), tr: mm(2), bl: mm(3), br: mm(4) },
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'start',
      detachMargins: true,
      detachMarginConnector: true,
      stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
      splitOverride: { cols: [gridUnits(2), gridUnits(3)], rows: [gridUnits(4)] },
      screwHoles: {
        enabled: true,
        diameter: mm(3.5),
        headStyle: 'countersink',
        headDiameter: mm(7),
        counterboreDepth: mm(2),
        screwsPerPiece: 4,
        edgeInsetCells: 1,
        cellCorner: 'inner',
      },
      mountMagnets: {
        enabled: true,
        diameter: mm(6),
        clearance: mm(0.2),
        depth: mm(2),
        perPiece: 4,
        chamfer: true,
        crushRibs: true,
      },
    };
    expect(migrateBaseplateParams(stored)).toEqual(stored);
  });

  it('preserves connectorNubs when true', () => {
    const stored = {
      magnetHoles: true,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 5,
      paddingRight: 5,
      paddingFront: 0,
      paddingBack: 0,
      connectorNubs: true,
    };
    const result = migrateBaseplateParams(stored);
    expect(result.connectorNubs).toBe(true);
  });

  it('omits connectorNubs when not present in stored data', () => {
    const stored = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
    };
    const result = migrateBaseplateParams(stored);
    expect(result.connectorNubs).toBeUndefined();
  });

  it('preserves solidFloor + clamped thickness across a save/load round-trip', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
    };
    expect(migrateBaseplateParams({ ...base, solidFloor: true }).solidFloor).toBe(true);
    expect(migrateBaseplateParams({ ...base, solidFloor: false }).solidFloor).toBe(false);
    // Absent → undefined (treated as off downstream)
    expect(migrateBaseplateParams(base).solidFloor).toBeUndefined();
    // Thickness preserved when valid, clamped when out of range.
    expect(migrateBaseplateParams({ ...base, solidFloorThickness: 1.5 }).solidFloorThickness).toBe(
      1.5
    );
    expect(migrateBaseplateParams({ ...base, solidFloorThickness: 999 }).solidFloorThickness).toBe(
      SOLID_FLOOR_MAX_MM
    );
    expect(migrateBaseplateParams({ ...base, solidFloorThickness: 0 }).solidFloorThickness).toBe(
      SOLID_FLOOR_MIN_MM
    );
  });

  it('preserves overTile across a save/load round-trip', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 6,
      paddingRight: 6,
      paddingFront: 0,
      paddingBack: 0,
    };
    expect(migrateBaseplateParams({ ...base, overTile: true }).overTile).toBe(true);
    expect(migrateBaseplateParams({ ...base, overTile: false }).overTile).toBe(false);
    // Absent → undefined (treated as off downstream)
    expect(migrateBaseplateParams(base).overTile).toBeUndefined();
  });

  // Without this an imported or migrated layout reverts a shaped plate to
  // sliced sockets, silently changing geometry the user had already printed.
  it('preserves wholeCellsOnly across a save/load round-trip', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 6,
      paddingRight: 6,
      paddingFront: 0,
      paddingBack: 0,
    };
    expect(migrateBaseplateParams({ ...base, wholeCellsOnly: true }).wholeCellsOnly).toBe(true);
    expect(migrateBaseplateParams({ ...base, wholeCellsOnly: false }).wholeCellsOnly).toBe(false);
    expect(migrateBaseplateParams(base).wholeCellsOnly).toBeUndefined();
    // A non-boolean from an untrusted payload is dropped, not coerced.
    expect(
      migrateBaseplateParams({ ...base, wholeCellsOnly: 'yes' }).wholeCellsOnly
    ).toBeUndefined();
  });

  it('preserves overTileHalfGrid across a save/load round-trip', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 6,
      paddingRight: 6,
      paddingFront: 0,
      paddingBack: 0,
      overTile: true,
    };
    expect(migrateBaseplateParams({ ...base, overTileHalfGrid: true }).overTileHalfGrid).toBe(true);
    expect(migrateBaseplateParams({ ...base, overTileHalfGrid: false }).overTileHalfGrid).toBe(
      false
    );
    expect(migrateBaseplateParams(base).overTileHalfGrid).toBeUndefined();
  });

  it('returns defaults for null input', () => {
    const result = migrateBaseplateParams(null);
    expect(result.magnetHoles).toBe(false);
    expect(result.connectorNubs).toBeUndefined();
  });

  it('preserves and clamps a persisted stackPrint config', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
    };
    const result = migrateBaseplateParams({
      ...base,
      // `mode` is a dropped legacy field — migration ignores it.
      stackPrint: { enabled: true, gapMm: 5, mixedSizes: true, mode: 'sacrificialSheet' },
    });
    expect(result.stackPrint).toEqual({
      enabled: true,
      mixedSizes: true,
      gapMm: 1, // clamped to STACK_PRINT_MAX_GAP_MM
    });
    // Absent or malformed → undefined
    expect(migrateBaseplateParams(base).stackPrint).toBeUndefined();
    expect(
      migrateBaseplateParams({ ...base, stackPrint: { gapMm: 3 } }).stackPrint
    ).toBeUndefined();
  });

  it('persists the detachMargins opt-in even alongside stack-print', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 10,
      paddingRight: 10,
      paddingFront: 10,
      paddingBack: 10,
    };
    expect(migrateBaseplateParams({ ...base, detachMargins: true }).detachMargins).toBe(true);
    expect(migrateBaseplateParams({ ...base }).detachMargins).toBeUndefined();
    // Mutual exclusivity is resolved at runtime (buildFullParams/UI), so the
    // stored opt-in survives migration even when stacking is also enabled.
    expect(
      migrateBaseplateParams({
        ...base,
        detachMargins: true,
        stackPrint: { enabled: true, gapMm: 1 },
      }).detachMargins
    ).toBe(true);
  });

  it('preserves connectorStyle when dovetail key', () => {
    const stored = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
    };
    const result = migrateBaseplateParams(stored);
    expect(result.connectorStyle).toBe('dovetailKey');
  });

  it('omits connectorStyle when absent or invalid', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
    };
    expect(migrateBaseplateParams(base).connectorStyle).toBeUndefined();
    expect(
      migrateBaseplateParams({ ...base, connectorStyle: 'nonsense' }).connectorStyle
    ).toBeUndefined();
  });

  it('migrates old format (no paddingLeft) preserving magnets', () => {
    const stored = { magnetHoles: true, magnetDiameter: 8, magnetDepth: 3 };
    const result = migrateBaseplateParams(stored);
    expect(result.magnetHoles).toBe(true);
    expect(result.paddingLeft).toBe(0);
    expect(result.connectorNubs).toBeUndefined();
  });

  // — the user's connector fit offset must survive save/load.
  it('preserves connectorFitOffset across a save/load round-trip', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      connectorNubs: true,
    };
    expect(migrateBaseplateParams({ ...base, connectorFitOffset: 0.15 }).connectorFitOffset).toBe(
      0.15
    );
    expect(migrateBaseplateParams({ ...base, connectorFitOffset: -0.1 }).connectorFitOffset).toBe(
      -0.1
    );
    // Absent → undefined (nominal clearance downstream).
    expect(migrateBaseplateParams(base).connectorFitOffset).toBeUndefined();
  });

  it('clamps an out-of-range connectorFitOffset to the allowed bounds', () => {
    const base = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      connectorNubs: true,
    };
    // Beyond ±0.3 collapses to the boundary.
    expect(migrateBaseplateParams({ ...base, connectorFitOffset: 5 }).connectorFitOffset).toBe(0.3);
    expect(migrateBaseplateParams({ ...base, connectorFitOffset: -5 }).connectorFitOffset).toBe(
      -0.3
    );
  });

  it('preserves invertDovetails, lightweight, cornerRadius, and cornerRadii', () => {
    const stored = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      invertDovetails: true,
      lightweight: false,
      cornerRadius: 3.5,
      cornerRadii: { tl: 1, tr: 2, bl: 3, br: 4 },
    };
    const result = migrateBaseplateParams(stored);
    expect(result.invertDovetails).toBe(true);
    expect(result.lightweight).toBe(false);
    expect(result.cornerRadius).toBe(3.5);
    expect(result.cornerRadii).toEqual({ tl: 1, tr: 2, bl: 3, br: 4 });
  });

  it('clamps cornerRadius and cornerRadii to the largest radius a plate can take', () => {
    const stored = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      cornerRadius: 9999,
      cornerRadii: { tl: -5, tr: 500, bl: 10, br: 9999 },
    };
    const result = migrateBaseplateParams(stored);
    expect(result.cornerRadius).toBe(CORNER_RADIUS_MAX_MM);
    expect(result.cornerRadii).toEqual({ tl: 0, tr: 500, bl: 10, br: CORNER_RADIUS_MAX_MM });
  });

  it('bounds the corner radius at half the widest plate the tool can make', () => {
    const widestSideMm = CONSTRAINTS.GRID_MAX * GRID_PITCH_MM_MAX + 2 * PADDING_MAX;
    expect(CORNER_RADIUS_MAX_MM).toBe(widestSideMm / 2);
  });

  it('ignores invalid cornerRadii shape', () => {
    const stored = {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      cornerRadii: { tl: 'oops' },
    };
    const result = migrateBaseplateParams(stored);
    expect(result.cornerRadii).toBeUndefined();
  });

  const currentShapeBase = {
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
  };

  // Without this a reload reverts a hand-drawn split to the automatic plan.
  it('preserves splitOverride across a save/load round-trip', () => {
    const result = migrateBaseplateParams({
      ...currentShapeBase,
      splitOverride: { cols: [2, 3], rows: [4, 0.5] },
    });
    expect(result.splitOverride).toEqual({ cols: [2, 3], rows: [4, 0.5] });
  });

  it('drops a malformed splitOverride instead of crashing', () => {
    expect(
      migrateBaseplateParams({ ...currentShapeBase, splitOverride: 'oops' }).splitOverride
    ).toBeUndefined();
    expect(
      migrateBaseplateParams({ ...currentShapeBase, splitOverride: { cols: [2] } }).splitOverride
    ).toBeUndefined();
    expect(
      migrateBaseplateParams({
        ...currentShapeBase,
        splitOverride: { cols: [2, -1], rows: [3] },
      }).splitOverride
    ).toBeUndefined();
    expect(
      migrateBaseplateParams({
        ...currentShapeBase,
        splitOverride: { cols: [], rows: [3] },
      }).splitOverride
    ).toBeUndefined();
  });

  it('preserves mountMagnets across a save/load round-trip', () => {
    const full = {
      enabled: true,
      diameter: 6,
      depth: 2,
      perPiece: 6,
      chamfer: true,
      crushRibs: true,
    };
    expect(
      migrateBaseplateParams({ ...currentShapeBase, mountMagnets: full }).mountMagnets
    ).toEqual(full);
  });

  it('keeps two-decimal magnet diameters through a reload', () => {
    const migrated = migrateBaseplateParams({
      ...currentShapeBase,
      magnetDiameter: 6.45,
      mountMagnets: { enabled: true, diameter: 6.45, depth: 2 },
    });
    expect(migrated.magnetDiameter).toBe(6.45);
    expect(migrated.mountMagnets?.diameter).toBe(6.45);
    expect(migrateBaseplateParams({ magnetDiameter: 6.45 }).magnetDiameter).toBe(6.45);
  });

  it('clamps mountMagnets, fills a missing depth and drops an invalid object', () => {
    const clamped = migrateBaseplateParams({
      ...currentShapeBase,
      mountMagnets: { enabled: true, diameter: 99 },
    }).mountMagnets;
    expect(clamped?.diameter).toBe(MOUNT_MAGNET_MAX_DIAMETER_MM);
    expect(clamped?.depth).toBe(MOUNT_MAGNET_DEFAULT_DEPTH_MM);
    expect(
      migrateBaseplateParams({ ...currentShapeBase, mountMagnets: { diameter: 6 } }).mountMagnets
    ).toBeUndefined();
  });

  it('preserves screwHoles across a save/load round-trip', () => {
    const full = {
      enabled: true,
      diameter: 3.4,
      headStyle: 'counterbore',
      headDiameter: 5.5,
      counterboreDepth: 3,
      screwsPerPiece: 6,
      edgeInsetCells: 1,
      cellCorner: 'inner',
    };
    expect(migrateBaseplateParams({ ...currentShapeBase, screwHoles: full }).screwHoles).toEqual(
      full
    );
    const minimal = { enabled: false, diameter: 3.4, headStyle: 'countersink' };
    const migrated = migrateBaseplateParams({
      ...currentShapeBase,
      screwHoles: minimal,
    }).screwHoles;
    expect(migrated).toEqual(minimal);
    expect(migrated).not.toHaveProperty('headDiameter');
  });

  it('clamps screwHoles numbers and drops an invalid object', () => {
    const result = migrateBaseplateParams({
      ...currentShapeBase,
      screwHoles: {
        enabled: true,
        diameter: 999,
        headStyle: 'counterbore',
        counterboreDepth: 99,
        screwsPerPiece: 0,
        edgeInsetCells: 99,
        cellCorner: 'diagonal',
      },
    });
    expect(result.screwHoles).toEqual({
      enabled: true,
      diameter: 8,
      headStyle: 'counterbore',
      counterboreDepth: 6,
      screwsPerPiece: 1,
      edgeInsetCells: 4,
    });
    expect(
      migrateBaseplateParams({
        ...currentShapeBase,
        screwHoles: { enabled: true, diameter: 3.4, headStyle: 'oops' },
      }).screwHoles
    ).toBeUndefined();
    expect(
      migrateBaseplateParams({
        ...currentShapeBase,
        screwHoles: { diameter: 3.4, headStyle: 'countersink' },
      }).screwHoles
    ).toBeUndefined();
  });

  it('preserves fractionalEdgeX/Y and drops invalid values', () => {
    const result = migrateBaseplateParams({
      ...currentShapeBase,
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'end',
    });
    expect(result.fractionalEdgeX).toBe('start');
    expect(result.fractionalEdgeY).toBe('end');
    const invalid = migrateBaseplateParams({ ...currentShapeBase, fractionalEdgeX: 'middle' });
    expect(invalid.fractionalEdgeX).toBeUndefined();
  });

  it('preserves stackPrint.copies, rounded and clamped', () => {
    const base = { ...currentShapeBase, stackPrint: { enabled: true, gapMm: 0.2 } };
    expect(migrateBaseplateParams(base).stackPrint).toEqual({ enabled: true, gapMm: 0.2 });
    expect(
      migrateBaseplateParams({
        ...currentShapeBase,
        stackPrint: { enabled: true, gapMm: 0.2, copies: 3 },
      }).stackPrint
    ).toEqual({ enabled: true, gapMm: 0.2, copies: 3 });
    expect(
      migrateBaseplateParams({
        ...currentShapeBase,
        stackPrint: { enabled: true, gapMm: 0.2, copies: 999 },
      }).stackPrint?.copies
    ).toBe(20);
  });
});

describe('getDefaultDrawerSize', () => {
  it('returns portrait dimensions for mobile viewports', () => {
    const size = getDefaultDrawerSize(375);
    expect(size.depth).toBeGreaterThan(size.width);
    expect(size).toEqual({ width: 6, depth: 9, height: 12 });
  });

  it('returns landscape dimensions for desktop viewports', () => {
    const size = getDefaultDrawerSize(1024);
    expect(size.width).toBeGreaterThan(size.depth);
    expect(size).toEqual({ width: 10, depth: 8, height: 12 });
  });

  it('uses MD breakpoint as the threshold', () => {
    const mobile = getDefaultDrawerSize(BREAKPOINTS.MD - 1);
    const desktop = getDefaultDrawerSize(BREAKPOINTS.MD);
    expect(mobile.depth).toBeGreaterThan(mobile.width);
    expect(desktop.width).toBeGreaterThan(desktop.depth);
  });
});
