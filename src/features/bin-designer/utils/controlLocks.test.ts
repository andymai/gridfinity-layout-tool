import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import type { BinParams } from '@/features/bin-designer/types';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types/base';
import type { TFunction } from '@/i18n';
import { getFeatureStatus } from '@/shared/constraints';
import {
  controlLocks,
  customShapeLock,
  dividerPatternLock,
  footLatticeLocks,
  labelTabsLock,
  lidLock,
  lowFrontUnavailable,
  raisedShapesLock,
  slideTrayLock,
  slideTrayProbe,
} from './controlLocks';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';

const t: TFunction = (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
const FACTS = { nozzleSizeMm: 0.4, shapeEditorOpen: false };

type Over = { [K in keyof BinParams]?: BinParams[K] };
const bin = (over: Over = {}): BinParams => ({ ...DEFAULT_BIN_PARAMS, ...over });
const base = (over: Partial<BinParams['base']>): BinParams['base'] => ({
  ...DEFAULT_BIN_PARAMS.base,
  ...over,
});
const locked = (params: BinParams): Record<string, string> =>
  Object.fromEntries(controlLocks(params, t, FACTS).map((lock) => [lock.control, lock.reason]));

// A 2×2 bin with its back right quarter cut away, at half-unit resolution.
const L_SHAPE = {
  width: 2,
  depth: 2,
  cellMask: {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  },
};

describe('controlLocks', () => {
  it('locks only the add-ons that a plain bin cannot carry', () => {
    expect(locked(bin())).toEqual({
      'knifeRest.enabled': 'binDesigner.knifeRest.needsSlots',
    });
  });

  it('locks every rectangular part and the shaped text on a custom shape', () => {
    const locks = locked(bin(L_SHAPE));
    for (const card of ['standard', 'bento', 'slotted']) {
      expect(locks[`interior.${card}`]).toBe('binDesigner.shape.custom.unavailable');
    }
    expect(locks['interior.solid']).toBeUndefined();
    expect(locks['label.enabled']).toBe('binDesigner.shape.custom.unavailable');
    expect(locks['scoop.enabled']).toBe('binDesigner.shape.custom.unavailable');
    expect(locks['overhang.feet']).toBeUndefined();
    expect(locks['surfaceText.walls']).toBe('binDesigner.walls.text.disabledPolygon');
    // The lid text section mounts only with a lid.
    expect(locks['surfaceText.lidText']).toBeUndefined();
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    expect(locked(bin({ ...L_SHAPE, lid }))['surfaceText.lidText']).toBe(
      'binDesigner.lid.text.disabledPolygon'
    );
    expect(locks['base.footLatticeX']).toBe('binDesigner.footLattice.customShapeHint');
    expect(locks['base.footLatticeY']).toBe('binDesigner.footLattice.customShapeHint');
    // The shape control itself stays live, so the shape can be removed.
    expect(locks.cellMask).toBeUndefined();
  });

  it('keeps Removable selectable from a solid bin, where picking the card resolves the conflict', () => {
    const params = bin({ style: 'solid', base: base({ solid: true }) });
    expect(getFeatureStatus(params, 'style.slotted').available).toBe(false);
    expect(locked(params)['interior.slotted']).toBeUndefined();
  });

  it('locks Removable on a nesting base, which no card choice resolves', () => {
    const nesting = base({
      style: 'lid',
      trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
    });
    const params = bin({ base: nesting });
    const status = getFeatureStatus(params, 'style.slotted');
    expect(status.conflicts).toContain('base.lid');
    expect(locked(params)['interior.slotted']).toBe(status.reason);
  });

  it('locks Removable while a divider is angled, since slots have no angled form', () => {
    const params = bin({
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        cells: [0, 1],
        dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 3, offsetEnd: -3 }],
      },
    });
    expect(locked(params)['interior.slotted']).toBe('binDesigner.angledDividers.slotIncompatible');
  });

  it('lists the pocket editor lock only on a solid bin, the one card that opens it', () => {
    const blocked = bin({ style: 'solid', base: base({ solid: true, lightweight: true }) });
    const reason = getFeatureStatus(blocked, 'cutouts').reason;
    expect(reason).toBeDefined();
    expect(locked(blocked).cutouts).toBe(reason);
    const standard = bin({ base: base({ lightweight: true }) });
    expect(getFeatureStatus(standard, 'cutouts').available).toBe(false);
    expect(locked(standard).cutouts).toBeUndefined();
  });

  it('locks label tabs on a bin too short for one, before any engine reason', () => {
    const tooShort = 'binDesigner.labelTabsUnavailableMinHeight';
    expect(locked(bin({ height: 1 }))['label.enabled']).toBe(tooShort);
    expect(locked(bin({ height: 3 }))['label.enabled']).toBeUndefined();

    const engineReason = labelTabsLock(bin({ style: 'slotted', height: 3 }), t);
    expect(engineReason).toBeDefined();
    expect(engineReason).not.toBe(tooShort);
    expect(labelTabsLock(bin({ style: 'slotted', height: 1 }), t)).toBe(tooShort);
  });

  it('locks a pattern that is off on a bin too large for one, and keeps one that is on live', () => {
    const max = DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION;
    const large = bin({ width: max + 1, depth: 2 });
    const tooLarge = `binDesigner.size.patternNeedsSmallBin ${JSON.stringify({ max })}`;
    expect(locked(large)['wallPattern.enabled']).toBe(tooLarge);
    expect(locked(large)['floorPattern.enabled']).toBe(tooLarge);
    expect(locked(large).cellMask).toBe(
      `binDesigner.size.customShapeNeedsSmallBin ${JSON.stringify({ max })}`
    );
    const on = bin({
      width: max + 1,
      depth: 2,
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true },
    });
    expect(locked(on)['wallPattern.enabled']).toBeUndefined();
    const floorOn = bin({
      width: max + 1,
      depth: 2,
      floorPattern: {
        ...DEFAULT_BIN_PARAMS.floorPattern,
        enabled: true,
      } as BinParams['floorPattern'],
    });
    expect(locked(floorOn)['floorPattern.enabled']).toBeUndefined();
  });

  it('keeps the shape control live on a large bin while its editor is open', () => {
    const large = bin({ width: DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION + 1 });
    expect(customShapeLock(large, t, true)).toBeUndefined();
    expect(customShapeLock(large, t, false)).toBeDefined();
  });

  it('marks the integral-foot controls as superseded by detachable feet', () => {
    const locks = locked(bin({ base: base({ feet: 'detachable' }) }));
    expect(locks['base.halfSockets']).toBe('binDesigner.detachableFeet.supersedes');
    expect(locks['base.lightweight']).toBe('binDesigner.detachableFeet.supersedes');
    expect(locks['overhang.feet']).toBeUndefined();
  });

  it('locks the overhang feet under detachable feet while the overhang is on', () => {
    const feet = base({ feet: 'detachable' });
    const sides = { left: 0, right: 0, front: 0, back: 0 };
    const flagged = bin({ base: feet, overhang: { ...sides, enabled: true } });
    expect(locked(flagged)['overhang.feet']).toBe('binDesigner.detachableFeet.supersedes');
    const legacy = bin({ base: feet, overhang: { ...sides, left: 5 } });
    expect(locked(legacy)['overhang.feet']).toBe('binDesigner.detachableFeet.supersedes');
    const off = bin({ base: feet, overhang: { ...sides, left: 5, enabled: false } });
    expect(locked(off)['overhang.feet']).toBeUndefined();
  });

  it('locks the feet and the taper of an overhang on a custom shape', () => {
    const sides = { left: 5, right: 0, front: 0, back: 0 };
    const on = locked(bin({ ...L_SHAPE, overhang: { ...sides, customShape: true } }));
    expect(on['overhang.feet']).toBe('binDesigner.shape.custom.unavailable');
    expect(on['overhang.taper']).toBe('binDesigner.shape.custom.unavailable');
    const dormant = locked(bin({ ...L_SHAPE, overhang: sides }));
    expect(dormant['overhang.feet']).toBeUndefined();
  });

  it('locks Open side until an outer wall is picked, while wall cutouts are on', () => {
    const { walls } = DEFAULT_BIN_PARAMS;
    const off = { ...walls.left, enabled: false };
    const none = { ...walls, enabled: true, left: off, right: off, front: off, back: off };
    const reason = 'binDesigner.wallCutouts.openSideNeedsWall';
    expect(locked(bin({ walls: none }))['walls.openSide']).toBe(reason);
    const dividers = { ...none, interior: { ...off, enabled: true } };
    expect(locked(bin({ walls: dividers }))['walls.openSide']).toBe(reason);
    const front = { ...none, front: { ...off, enabled: true } };
    expect(locked(bin({ walls: front }))['walls.openSide']).toBeUndefined();
    expect(locked(bin({ walls: { ...none, enabled: false } }))['walls.openSide']).toBeUndefined();
    const solid = bin({ walls: none, style: 'solid', base: base({ solid: true }) });
    expect(locked(solid)['walls.enabled']).toBeDefined();
    expect(locked(solid)['walls.openSide']).toBeUndefined();
  });

  it('locks the lid cutout editor where the lid has no face to cut', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    expect(locked(bin({ lid }))['lid.cutouts']).toBeUndefined();
    const noLip = locked(bin({ lid, base: base({ stackingLip: false }) }));
    expect(noLip['lid.cutouts']).toBe('binDesigner.lid.editCutoutsBlocked');
    expect(locked(bin({ base: base({ stackingLip: false }) }))['lid.cutouts']).toBeUndefined();
  });

  it('leaves label tabs out of an interior that is not standard', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
    expect(locked(bin({ height: 1, label }))['label.enabled']).toBeDefined();
    const solid = locked(bin({ height: 1, label, style: 'solid', base: base({ solid: true }) }));
    expect(solid['label.enabled']).toBeUndefined();
    expect(solid['label.mode.socket']).toBeUndefined();
  });

  it('leaves out the controls inside a toggle that is locked', () => {
    const nesting = (over: Over = {}): BinParams =>
      bin({
        base: base({
          style: 'lid',
          trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true, attachment: 'magnetic' },
        }),
        ...over,
      });
    expect(locked(nesting())['base.magnetChamfer']).toBe('binDesigner.base.magnetChamferNesting');
    const maskLocked = locked(nesting(L_SHAPE));
    expect(maskLocked['base.magnet']).toBeDefined();
    expect(maskLocked['base.magnetChamfer']).toBeUndefined();

    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
    expect(locked(bin({ width: 0.5, label }))['label.mode.socket']).toBeDefined();
    const short = locked(bin({ width: 0.5, height: 1, label }));
    expect(short['label.enabled']).toBeDefined();
    expect(short['label.mode.socket']).toBeUndefined();

    const wallPattern = { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true };
    expect(locked(bin({ wallPattern }))['wallPattern.dividers']).toBe(
      'binDesigner.walls.pattern.dividers.noDividers'
    );
    const tile = locked(bin({ wallPattern, base: base({ tile: true }) }));
    expect(tile['wallPattern.enabled']).toBeDefined();
    expect(tile['wallPattern.dividers']).toBeUndefined();
  });

  it('locks the stacking lip under a slant, and keeps the slant itself live', () => {
    const locks = locked(bin({ slant: { angleDeg: 30, side: 'back' } }));
    expect(locks['base.stackingLip']).toBe('binDesigner.slant.noStackingLip');
    expect(locks.slant).toBeUndefined();
  });

  it.each([
    ['a solid bin', { base: base({ solid: true }) }, 'solidInteriorSummary'],
    ['a spacer', { base: base({ spacer: true }) }, 'spacer'],
    ['a slotted bin', { style: 'slotted' }, 'slottedInteriorSummary'],
  ] as const)('names %s as the reason for no low front', (_, overrides, label) => {
    expect(lowFrontUnavailable(bin(overrides), t)).toBe(
      `binDesigner.lowFront.unavailable ${JSON.stringify({ feature: `binDesigner.${label}` })}`
    );
  });

  it('allows a low front on a plain bin, and says when the bin is too short', () => {
    expect(lowFrontUnavailable(bin({ height: 6 }), t)).toBeUndefined();
    expect(lowFrontUnavailable(bin({ height: 1 }), t)).toBe('binDesigner.settingsSync.tooShort');
  });

  it('locks the front label where no plate fits, and keeps one that is on live', () => {
    const lowFront = { side: 'front', heightMm: 6, angleDeg: 45 } as const;
    const lock = (over: Over): string | undefined => locked(bin(over))['lowFront.label'];
    expect(lock({ height: 6, lowFront })).toBeUndefined();
    expect(lock({ height: 6 })).toBeUndefined();
    expect(lock({ height: 2, lowFront })).toBe('binDesigner.settingsSync.tooShort');
    const on = { ...lowFront, label: { plates: 'wide' } } as const;
    expect(lock({ height: 2, lowFront: on })).toBeUndefined();
  });

  it('locks the floor texture on a bin with no closed floor, and keeps one that is on live', () => {
    expect(locked(bin()).floorTexture).toBeUndefined();
    const solid = { base: base({ solid: true }) };
    expect(locked(bin(solid)).floorTexture).toBe('binDesigner.floorTexture.noFloor');
    expect(
      locked(bin({ ...solid, floorTexture: { pattern: 'ribs' } })).floorTexture
    ).toBeUndefined();
  });

  it('locks the wall texture on a bin with no walls, and keeps one that is on live', () => {
    expect(locked(bin()).wallTexture).toBeUndefined();
    const because = (feature: string): string =>
      `binDesigner.lowFront.unavailable ${JSON.stringify({ feature })}`;
    const spacer = { base: base({ spacer: true }) };
    expect(locked(bin(spacer)).wallTexture).toBe(because('binDesigner.spacer'));
    expect(locked(bin({ base: base({ tile: true }) })).wallTexture).toBe(
      because('binDesigner.tile')
    );
    expect(
      locked(bin({ ...spacer, wallTexture: { pattern: 'ribs' } })).wallTexture
    ).toBeUndefined();
  });

  it('locks the lid texture under a stack grid, and keeps one that is on live', () => {
    const lock = (over: Partial<BinParams['lid']>) =>
      locked(bin({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, ...over } }))['lid.texture'];
    const covered = 'binDesigner.lid.text.disabledStackable';
    expect(lock({ stackableTop: false })).toBeUndefined();
    expect(lock({ stackableTop: true })).toBe(covered);
    expect(lock({ stackableTop: true, stackLipOnly: true })).toBeUndefined();
    expect(lock({ stackableTop: true, stackLipOnly: true, separateStackPlate: true })).toBe(
      covered
    );
    expect(lock({ stackableTop: true, attachment: 'slide' })).toBeUndefined();
    expect(lock({ stackableTop: true, texture: { pattern: 'ribs' } })).toBeUndefined();
    expect(lock({ stackableTop: true, enabled: false })).toBeUndefined();
  });

  it('names the feature that keeps a slant off, and keeps a slant that is on live', () => {
    const lightweight = base({ lightweight: true });
    expect(locked(bin({ base: lightweight })).slant).toBe(
      `binDesigner.slant.unavailable ${JSON.stringify({ feature: 'binDesigner.lightweight' })}`
    );
    const on = bin({ base: lightweight, slant: { angleDeg: 30, side: 'back' } });
    expect(locked(on).slant).toBeUndefined();
  });

  it('asks for the stacking lip first when a lid needs one', () => {
    const params = bin({
      base: base({ stackingLip: false }),
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
    });
    expect(lidLock(params, t)).toBe('binDesigner.lid.requiresStackingLip');
    // A sliding lid runs in a channel of its own.
    const slide = { ...params, lid: { ...params.lid, attachment: 'slide' as const } };
    expect(lidLock(slide, t)).not.toBe('binDesigner.lid.requiresStackingLip');
  });

  it('lists a nested control only while its parent shows', () => {
    const lightweight = base({ lightweight: true });
    expect(locked(bin({ base: lightweight }))['base.magnetChamfer']).toBeUndefined();
    expect(locked(bin({ base: { ...lightweight, style: 'magnet' } }))['base.magnetChamfer']).toBe(
      'binDesigner.base.magnetChamferLightweight'
    );
    expect('lid.relieveInterior' in locked(bin())).toBe(false);
  });

  it('locks the split alignment connector over a hollow lightweight floor', () => {
    expect(locked(bin({ base: base({ lightweight: true }) }))['splitConnectors.enabled']).toBe(
      'binDesigner.splitConnectorsUnavailableLightweight'
    );
    expect(locked(bin())['splitConnectors.enabled']).toBeUndefined();
    // A socketless base has a solid floor under its spacer.
    const flat = bin({ base: base({ style: 'flat', spacer: true }) });
    expect(locked(flat)['splitConnectors.enabled']).toBeUndefined();
  });

  it('locks detachable feet on a wall too thin to hold their pins', () => {
    expect(locked(bin({ wallThickness: 0.8 }))['base.feet']).toBe(
      'binDesigner.detachableFeetNeedsThickerWall'
    );
    expect(locked(bin({ wallThickness: 1.2 }))['base.feet']).toBeUndefined();
  });

  it('locks the rim fillet on a tile, and leaves it live on a plain lipless bin', () => {
    expect(locked(bin({ base: base({ stackingLip: false, tile: true }) }))['base.rimFillet']).toBe(
      'binDesigner.base.rimFillet.unavailable'
    );
    expect(locked(bin({ base: base({ stackingLip: false }) }))['base.rimFillet']).toBeUndefined();
  });

  it('locks socket labels where no standard plate fits', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
    expect(locked(bin({ width: 0.5, label }))['label.mode.socket']).toBe(
      'binDesigner.tabMode.socketTooNarrow'
    );
    expect(locked(bin({ width: 1, label }))['label.mode.socket']).toBeUndefined();
  });

  it('locks a pull tab that is off, and keeps one that is on live', () => {
    expect(locked(bin(L_SHAPE))['pullTab.enabled']).toBe('binDesigner.pullTab.rectangularOnly');
    const on = bin({ ...L_SHAPE, pullTab: { ...DEFAULT_PULL_TAB, enabled: true } });
    expect(locked(on)['pullTab.enabled']).toBeUndefined();
  });

  it('tells a solid bin its dividers are solid before it reads the shape', () => {
    const solid = bin({ ...L_SHAPE, style: 'solid', base: base({ solid: true }) });
    expect(dividerPatternLock(solid, t)).toBe('binDesigner.walls.pattern.dividers.notSolid');
  });

  it('asks a custom divider grid for its dividers, not the two directions', () => {
    const custom = (cells: number[], on: boolean): BinParams =>
      bin({
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: on, pitch: 20 },
          y: { enabled: on, pitch: 20 },
          layout: 'custom',
          customGrid: { cols: 2, rows: 1, cells },
        },
      });
    expect(dividerPatternLock(custom([0, 1], false), t)).toBeUndefined();
    expect(dividerPatternLock(custom([0, 0], true), t)).toBe(
      'binDesigner.walls.pattern.dividers.noSlots'
    );
  });
});

describe('raisedShapesLock', () => {
  const pattern = { enabled: true, pattern: 'round', scale: 0.5 } as const;

  it('opens on a hollow bin with a closed floor', () => {
    expect(raisedShapesLock(bin(), t)).toBeUndefined();
  });

  it('names the missing floor first, then the floor pattern', () => {
    expect(raisedShapesLock(bin({ base: base({ tile: true }), floorPattern: pattern }), t)).toBe(
      'binDesigner.raisedShapes.noFloor'
    );
    expect(raisedShapesLock(bin({ floorPattern: pattern }), t)).toBe(
      'binDesigner.floorPatternDisablesRaisedShapes'
    );
  });

  const peg = {
    id: 'p',
    shape: 'circle',
    x: 10,
    y: 10,
    width: 8,
    depth: 8,
    cutDepth: 10,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
  } as const;

  it('reports both directions of the floor pattern pair in the lock list', () => {
    expect(locked(bin({ floorPattern: pattern }))['raisedShapes']).toBe(
      'binDesigner.floorPatternDisablesRaisedShapes'
    );
    expect(locked(bin({ raisedShapes: [peg] }))['floorPattern.enabled']).toBe(
      'binDesigner.raisedShapesDisableFloorPattern'
    );
  });

  it('keeps the editor open on a design that carries both, so its shapes can be cleared', () => {
    const both = bin({ raisedShapes: [peg], floorPattern: pattern });
    expect(locked(both)['floorPattern.enabled']).toBe(
      'binDesigner.raisedShapesDisableFloorPattern'
    );
    expect(raisedShapesLock(both, t)).toBeUndefined();
  });
});

describe('slideTrayProbe', () => {
  it.each(['interior', 'rim'] as const)(
    'plans %s rails over a cavity that an overhang widens',
    (railMount) => {
      const slide = { ...DEFAULT_BIN_PARAMS.slide, railMount };
      const overhang = { left: 0, right: 42, front: 0, back: 42 };
      const overhung = slideTrayProbe(bin({ height: 6, slide, overhang }));
      expect(overhung.tray).not.toBeNull();
      expect(overhung).toEqual(slideTrayProbe(bin({ height: 6, slide, width: 3, depth: 3 })));
    }
  );
});

describe('slideTrayLock', () => {
  const slotted = (enabled: boolean) =>
    bin({ height: 6, style: 'slotted', slide: { ...DEFAULT_BIN_PARAMS.slide, enabled } });

  it('locks the switch of a tray that is off, and leaves one that is on free to turn off', () => {
    expect(locked(slotted(false))['slide.enabled']).toBe(
      'binDesigner.slideTray.unavailable.slotConflict'
    );
    expect(locked(slotted(true))['slide.enabled']).toBeUndefined();
  });

  it('leaves the switch open on a nesting bin that kept a slotted style', () => {
    const trayBottom = { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true };
    const nesting = { ...slotted(false), base: base({ style: 'lid', trayBottom }) };
    expect(slideTrayProbe(nesting).tray).not.toBeNull();
    expect(slideTrayLock(nesting, t)).toBeUndefined();
  });

  it('locks the switch of a base-only bin, which has nothing to slide a tray in', () => {
    const tile = bin({
      height: 6,
      base: base({ tile: true }),
      slide: { ...DEFAULT_BIN_PARAMS.slide, railMount: 'rim' },
    });
    expect(slideTrayLock(tile, t)).toBe('binDesigner.slideTray.unavailable.noCavity');
  });

  const leaning = {
    left: 0,
    right: 0,
    front: 5,
    back: 0,
    taper: { profile: 'chamfer', bandHeight: 25, left: 0, right: 0, front: 5, back: 0 },
  } as const;

  const threeColumns = {
    ...DEFAULT_BIN_PARAMS.compartments,
    cols: 3,
    rows: 1,
    cells: [0, 1, 2],
  };

  it.each([
    ['rail-below-floor', bin(), { railDropMm: 0 }],
    ['tray-too-wide', bin({ width: 1, height: 6 }), { trayWidthUnits: 0.5 }],
    ['tray-meets-divider', bin({ height: 6, compartments: threeColumns }), { trayWidthUnits: 0.5 }],
    ['wall-tapers', bin({ height: 6, overhang: leaning }), { railDropMm: 0 }],
    ['rail-below-floor', bin({ gridUnitMm: 8 }), { railDropMm: 0 }],
  ] as const)('stays open where a setting of the tray solves %s', (rejection, params, way) => {
    const on = { ...params, slide: { ...params.slide, enabled: true } };
    expect(slideTrayProbe(on).rejection).toBe(rejection);
    expect(slideTrayLock(params, t)).toBeUndefined();
    const solved = slideTrayProbe({ ...on, slide: { ...on.slide, ...way } });
    expect(solved.tray).not.toBeNull();
  });
});

describe('footLatticeLocks', () => {
  it('locks both axes under half sockets, unless detachable feet seat the bin', () => {
    expect(footLatticeLocks(bin({ base: base({ halfSockets: true }) }))).toEqual({
      lockedX: true,
      lockedY: true,
      reasonKey: 'binDesigner.footLattice.halfSocketsHint',
    });
    const detachable = bin({ base: base({ halfSockets: true, feet: 'detachable' }) });
    expect(footLatticeLocks(detachable).lockedX).toBe(false);
  });

  it('locks only the fractional axis', () => {
    expect(footLatticeLocks(bin({ width: 1.5, depth: 2 }))).toEqual({
      lockedX: true,
      lockedY: false,
      reasonKey: 'binDesigner.footLattice.fractionalHint',
    });
  });
});
