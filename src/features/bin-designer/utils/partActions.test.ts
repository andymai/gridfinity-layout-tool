import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DESIGNER_SETTINGS } from '@/features/bin-designer/settingsManifest';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, Cutout } from '@/shared/types/bin';
import type { PullTabWall } from '@/features/bin-designer/types/pullTab';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { DEFAULT_WALL_LABEL_SLOTS, resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import { resetAllStores } from '@/test/testUtils';
import {
  DETACHABLE_FEET_TARGET,
  EXACT_SIZES_TARGET,
  cutoutTarget,
  exactSizeTarget,
  wallCutoutTarget,
} from '../search/controlAvailability';
import type { PanelView } from './partActions';
import { partControl, partRemoval, partsOfSettings } from './partActions';
import type { BinPart } from './partRegions';
import { binParts } from './partRegions';

const D = DEFAULT_BIN_PARAMS;
const VIEW: PanelView = { wallCutoutsLinked: true, listsCutouts: false };
const grid = (cols: number, rows: number, cells: number[]): BinParams => ({
  ...D,
  width: 3,
  depth: 3,
  compartments: { ...D.compartments, cols, rows, cells },
});

function partOf(params: BinParams, key: string): BinPart {
  const part = binParts(params).find((p) => p.key === key);
  if (!part) throw new Error(`no part ${key}`);
  return part;
}

function remove(params: BinParams, key: string): BinParams | null {
  useDesignerStore.setState({ params });
  const removal = partRemoval(partOf(params, key), params);
  if (!removal) return null;
  removal(useDesignerStore.getState());
  return useDesignerStore.getState().params;
}

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
});

const EVERYTHING: BinParams = {
  ...grid(2, 1, [0, 1]),
  label: { ...D.label, enabled: true },
  scoop: { ...D.scoop, enabled: true },
  handles: { ...D.handles, enabled: true },
  walls: { ...D.walls, enabled: true },
  wallLabelSlots: { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true },
};

it('leads from each part to a section that the panel has', () => {
  const sections = DESIGNER_SETTINGS.map(({ controlId }) => controlId);
  for (const part of binParts(EVERYTHING)) {
    expect(sections).toContain(partControl(part, EVERYTHING, VIEW).controlId);
  }
});

it('leads from a wall cutout to its own size, or to the one for all of them', () => {
  const left = partOf(EVERYTHING, 'wallCutout:left');
  const targetIn = (view: PanelView) => partControl(left, EVERYTHING, view).target;
  expect(targetIn({ ...VIEW, wallCutoutsLinked: false })).toBe(wallCutoutTarget('left'));
  expect(targetIn({ ...VIEW, wallCutoutsLinked: true })).toBe(wallCutoutTarget('linked'));
});

const drawn = (id: string, over: Partial<Cutout> = {}): Cutout => ({
  ...{ id, shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10, cutDepth: 5 },
  ...{ rotation: 0, cornerRadius: 0, label: '', groupId: null },
  ...over,
});
const board = (...cutouts: Cutout[]): BinParams => ({
  ...D,
  style: 'solid',
  base: { ...D.base, solid: true },
  cutouts,
});

it('leads from a cutout to its place in the list, where the panel has one', () => {
  const params = board(drawn('a'), drawn('b'));
  const targetIn = (view: PanelView) => partControl(partOf(params, 'cutout:b'), params, view);
  expect(targetIn(VIEW)).toEqual({ controlId: 'bd-interior', target: undefined });
  expect(targetIn({ ...VIEW, listsCutouts: true }).target).toBe(cutoutTarget('b'));
});

it('leads from a divider or a compartment to the size that belongs to it', () => {
  const sizeOf = (params: BinParams, key: string): string | undefined =>
    partControl(partOf(params, key), params, VIEW).target;
  const tiles = grid(3, 2, [0, 1, 2, 3, 4, 5]);
  expect(sizeOf(tiles, 'divider:y:2:0')).toBe(exactSizeTarget('columns', 1));
  expect(sizeOf(tiles, 'divider:x:1:2')).toBe(exactSizeTarget('rows', 0));
  expect(sizeOf(tiles, 'compartment:5')).toBe(exactSizeTarget('columns', 2));
  expect(sizeOf(grid(1, 2, [0, 1]), 'compartment:1')).toBe(exactSizeTarget('rows', 1));
  const wide = grid(4, 1, [0, 0, 0, 1]);
  expect(sizeOf(wide, 'divider:y:3:0')).toBe(exactSizeTarget('columns', 0));
  expect(sizeOf(grid(2, 2, [0, 0, 1, 2]), 'compartment:0')).toBe(EXACT_SIZES_TARGET);
  // Walls that taper leave a compartment without one size, and a note says so.
  const taper = { enabled: true, profile: 'chamfer', bandHeight: 10 } as const;
  const flare = { left: 0, right: 8, front: 0, back: 0 };
  const tapered = {
    ...grid(2, 1, [0, 1]),
    overhang: { enabled: true, ...flare, taper: { ...taper, ...flare } },
  };
  expect(sizeOf(tapered, 'divider:y:1:0')).toBe(EXACT_SIZES_TARGET);
});

describe('taking a part away', () => {
  it.each([
    ['labelTab', (p: BinParams) => p.label.enabled],
    ['labelSlot', (p: BinParams) => resolveWallLabelSlots(p).enabled],
    ['scoop', (p: BinParams) => p.scoop.enabled],
    ['handle', (p: BinParams) => p.handles.enabled],
    ['lip', (p: BinParams) => p.base.stackingLip],
  ])('turns off the %s and keeps its settings', (key, isOn) => {
    const left = remove(EVERYTHING, key);
    expect(left && isOn(left)).toBe(false);
  });

  it('counts only the wall cutouts that open something', () => {
    const { walls } = EVERYTHING;
    const unseen = [{ width: 0 }, { depth: 0 }, { widthMm: 0 }].map((size) => ({
      ...walls.left,
      ...size,
    }));
    for (const left of unseen) {
      const params = { ...EVERYTHING, walls: { ...walls, left } };
      expect(binParts(params).map(({ key }) => key)).not.toContain('wallCutout:left');
      const none = remove(params, 'wallCutout:right');
      expect(none?.walls).toMatchObject({ enabled: false, right: walls.right });
    }
  });

  it('takes the cutout of one wall, and turns the feature off with the last one', () => {
    const left = remove(EVERYTHING, 'wallCutout:left');
    expect(left?.walls).toMatchObject({ enabled: true, left: { enabled: false } });
    expect(left?.walls.right).toEqual(EVERYTHING.walls.right);
    const none = left && remove(left, 'wallCutout:right');
    // Turned on again, it has its cutout back.
    expect(none?.walls).toMatchObject({ enabled: false, right: { enabled: true } });
  });

  it.each([
    ['are cut along its opening', {}, { width: 60, depth: 60 }],
    ['are cut along its opening and have no size of their own', {}, { width: 0 }],
    ['stand under its opening', { depthMm: 1 }, { width: 60, depth: 60 }],
    ['stand beside its opening', { widthMm: 10, alignment: 'left' }, { width: 60, depth: 60 }],
  ] as const)(
    'turns the feature off with the last wall when the dividers %s',
    (_, wall, divider) => {
      const { left } = EVERYTHING.walls;
      const right = { ...left, enabled: true, ...wall };
      const params: BinParams = {
        ...EVERYTHING,
        compartments: { ...EVERYTHING.compartments, dividerHeight: 15 },
        walls: {
          ...EVERYTHING.walls,
          ...{ right, left: { ...left, enabled: false } },
          interior: { ...left, enabled: true, ...divider },
        },
      };
      expect(remove(params, 'wallCutout:right')?.walls).toEqual({
        ...params.walls,
        enabled: false,
      });
    }
  );

  it('does not count a cutout of dividers that the bin does not have', () => {
    const { walls } = EVERYTHING;
    const interior = { ...walls.left, enabled: true };
    const params = { ...EVERYTHING, ...grid(1, 1, [0]), walls: { ...walls, interior } };
    const one = remove(params, 'wallCutout:left');
    const none = one && remove(one, 'wallCutout:right');
    expect(none?.walls).toMatchObject({ enabled: false, right: { enabled: true } });
  });

  it('takes the label slots and leaves the label tabs, and the other way round', () => {
    expect(remove(EVERYTHING, 'labelSlot')?.label.enabled).toBe(true);
    const left = remove(EVERYTHING, 'labelTab');
    expect(left && resolveWallLabelSlots(left).enabled).toBe(true);
  });

  it('takes one cutout, or all that show of a group, and leaves a locked one', () => {
    const group = { groupId: 'g' };
    const params = board(
      drawn('a'),
      drawn('b', group),
      drawn('c', group),
      drawn('hidden', { ...group, hidden: true }),
      drawn('d', { locked: true })
    );
    const idsLeft = (key: string) => remove(params, key)?.cutouts.map(({ id }) => id);
    expect(idsLeft('cutout:a')).toEqual(['b', 'c', 'hidden', 'd']);
    expect(idsLeft('cutout:g')).toEqual(['a', 'hidden', 'd']);
    expect(idsLeft('cutout:d')).toBeUndefined();
  });

  it('is not offered for a wall, the base or a compartment', () => {
    for (const key of ['wall:front', 'base', 'compartment:0']) {
      expect(remove(EVERYTHING, key)).toBeNull();
    }
  });

  it('joins the two compartments of a divider, and no others', () => {
    const left = remove(grid(3, 1, [0, 1, 2]), 'divider:y:1:0');
    expect(left?.compartments.cells).toEqual([0, 0, 1]);
  });

  it('is not offered where the rest would not be a rectangle, or another divider would go too', () => {
    // One tall compartment beside two short ones.
    expect(remove(grid(2, 2, [0, 1, 0, 2]), 'divider:y:1:0')).toBeNull();
    // An L round a corner touches its neighbour along two dividers.
    expect(remove(grid(2, 2, [0, 0, 0, 1]), 'divider:y:1:1')).toBeNull();
  });

  const halves = (own: Partial<BinParams['compartments']>): BinParams | null => {
    const params = grid(2, 1, [0, 1]);
    return remove({ ...params, compartments: { ...params.compartments, ...own } }, 'divider:y:1:0');
  };

  it('is not offered between two floors or colors that differ', () => {
    expect(halves({ floorRaises: [null, 8] })).toBeNull();
    expect(halves({ floorRaises: [8, null] })).toBeNull();
    expect(halves({ floorRaises: [8, 8] })?.compartments.floorRaises).toEqual([8]);
    expect(halves({ compartmentColors: ['#ff0000', null] })).toBeNull();
    expect(halves({ compartmentColors: ['#ff0000', '#00ff00'] })).toBeNull();
  });

  it('is not offered where a caption would go', () => {
    expect(halves({ compartmentTexts: ['Pliers', 'Cutters'] })).toBeNull();
    expect(halves({ compartmentTexts: ['', 'Cutters'] })).toBeNull();
    expect(halves({ labelIcons: [null, 'screw'] })).toBeNull();
    expect(halves({ compartmentTexts: ['Pliers', ''] })?.compartments.compartmentTexts).toEqual([
      'Pliers',
    ]);
  });

  it('is not offered on the divider that a pull tab stands on', () => {
    const tabbed = (walls: PullTabWall[]): BinParams => ({
      ...grid(3, 1, [0, 1, 2]),
      pullTab: { ...DEFAULT_PULL_TAB, enabled: true, walls },
    });
    expect(remove(tabbed(['center']), 'divider:y:1:0')).toBeNull();
    expect(remove(tabbed(['center']), 'divider:y:2:0')).not.toBeNull();
    expect(remove(tabbed(['front']), 'divider:y:1:0')).not.toBeNull();
  });

  it('is not offered where another moved divider would change', () => {
    const moved = (params: BinParams, a: number, b: number): BinParams => ({
      ...params,
      compartments: {
        ...params.compartments,
        dividerOverrides: [{ compartmentA: a, compartmentB: b, offsetStart: 5, offsetEnd: 5 }],
      },
    });
    const row = grid(3, 1, [0, 1, 2]);
    expect(remove(moved(row, 1, 2), 'divider:y:1:0')).toBeNull();
    // The other half of the wall below them would move too.
    expect(remove(moved(grid(2, 2, [0, 1, 2, 2]), 0, 2), 'divider:y:1:0')).toBeNull();

    expect(remove(moved(row, 0, 1), 'divider:y:1:0')?.compartments.cells).toEqual([0, 0, 1]);
    const far = remove(moved(grid(4, 1, [0, 1, 2, 3]), 2, 3), 'divider:y:1:0');
    expect(far?.compartments.dividerOverrides).toEqual([
      { compartmentA: 1, compartmentB: 2, offsetStart: 5, offsetEnd: 5 },
    ]);
    const below = remove(moved(grid(2, 2, [0, 1, 2, 3]), 0, 2), 'divider:y:1:0');
    expect(below?.compartments.dividerOverrides).toHaveLength(1);
  });
});

describe('a part that is printed apart from the bin', () => {
  const chef = {
    ...{ bladeLengthMm: 205, heelHeightMm: 47, spineThicknessMm: 2.3 },
    ...{ handleWidthMm: 23, handleHeightMm: 23, openEnd: 'end' as const },
  };
  const knife = drawn('k', { shape: 'knifeSlot', x: 20, y: 16, width: 215, depth: 3.8 });
  const WITH: Readonly<Record<string, BinParams>> = {
    lid: { ...D, lid: { ...D.lid, enabled: true } },
    feet: { ...D, base: { ...D.base, feet: 'detachable', feetPinDiameter: 6 } },
    tray: { ...D, width: 3, depth: 3, height: 8, slide: { ...D.slide, enabled: true } },
    rest: {
      ...board({ ...knife, cutDepth: 51, knife: chef }),
      ...{ width: 6, depth: 1, height: 8, knifeRest: { enabled: true, gapMm: 12 } },
    },
  };

  it.each([
    ['lid', 'bd-lid', undefined],
    ['feet', 'bd-base', DETACHABLE_FEET_TARGET],
    ['tray', 'bd-slide-tray', undefined],
    ['rest', 'bd-knife-rest', undefined],
  ])('leads from the %s to its settings, and those light it', (key, controlId, target) => {
    const part = partOf(WITH[key], key);
    expect(partControl(part, WITH[key], VIEW)).toEqual({ controlId, target });
    const path = target ? [target, controlId] : [controlId];
    const lit = partsOfSettings(path, binParts(WITH[key]), WITH[key]);
    expect(lit.map((other) => other.key)).toContain(key);
  });

  it('is turned off, with its own settings kept', () => {
    expect(remove(WITH.lid, 'lid')?.lid).toEqual(D.lid);
    expect(remove(WITH.tray, 'tray')?.slide).toEqual(D.slide);
    expect(remove(WITH.rest, 'rest')?.knifeRest).toEqual({ enabled: false, gapMm: 12 });
  });

  it('leaves no trace of detachable feet', () => {
    const { base } = remove(WITH.feet, 'feet') ?? D;
    expect(base).not.toHaveProperty('feet');
    expect(base).not.toHaveProperty('feetPinDiameter');
  });
});

describe('the parts that a place in the panel is for', () => {
  const keysOf = (params: BinParams, ...path: string[]): string[] =>
    partsOfSettings(path, binParts(params), params).map(({ key }) => key);

  it('has each part in the section that Edit leads to, but the room between dividers', () => {
    for (const part of binParts(EVERYTHING)) {
      const { controlId } = partControl(part, EVERYTHING, VIEW);
      const has = keysOf(EVERYTHING, controlId).includes(part.key);
      expect([part.key, has]).toEqual([part.key, part.kind !== 'compartment']);
    }
  });

  it('takes the cutout of one wall, and nothing for a wall without one', () => {
    const cutoutsOf = (side: 'left' | 'back' | 'linked') =>
      keysOf(EVERYTHING, wallCutoutTarget(side), 'bd-wall-cutouts');
    expect(cutoutsOf('left')).toEqual(['wallCutout:left']);
    expect(cutoutsOf('back')).toEqual([]);
    expect(cutoutsOf('linked')).toContain('wallCutout:right');
    const lShape: BinParams = {
      ...EVERYTHING,
      width: 2,
      depth: 2,
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    };
    expect(keysOf(lShape, wallCutoutTarget('back'), 'bd-wall-cutouts')).toEqual(['wallCutout']);
  });

  it('takes the compartments that a size goes for, and the dividers beside the sizes', () => {
    const tiles = grid(3, 2, [0, 1, 2, 3, 4, 5]);
    const inList = (target: string) => keysOf(tiles, target, EXACT_SIZES_TARGET, 'bd-interior');
    expect(inList(exactSizeTarget('columns', 1))).toEqual(['compartment:1', 'compartment:4']);
    expect(inList(exactSizeTarget('rows', 0)).sort()).toEqual([
      ...['compartment:0', 'compartment:1', 'compartment:2'],
    ]);
    expect(inList('bd-unknown').every((key) => key.startsWith('divider:'))).toBe(true);
    const overCell = (path: string) =>
      partsOfSettings([path], binParts(tiles), tiles, 3).map(({ key }) => key);
    expect(overCell('bd-interior')).toEqual(['compartment:3']);
    expect(overCell('bd-walls').every((key) => key.startsWith('wall:'))).toBe(true);
    expect(partsOfSettings([], binParts(tiles), tiles, 3)).toEqual([]);
    const merged = grid(2, 1, [0, 0]);
    expect(
      partsOfSettings(['bd-interior'], binParts(merged), merged, 0).map(({ key }) => key)
    ).toEqual(['inside']);
  });

  it('takes one cutout, or all of them', () => {
    const params = board(drawn('a'), drawn('b'));
    expect(keysOf(params, cutoutTarget('b'), 'bd-interior')).toEqual(['cutout:b']);
    expect(keysOf(params, 'bd-interior')).toEqual(['cutout:a', 'cutout:b']);
    expect(keysOf(params, cutoutTarget('hidden'), 'bd-interior')).toEqual([]);
  });

  it('has the inside of a bin without anything in it, and none for a setting of no part', () => {
    expect(keysOf(D, 'bd-interior')).toEqual(['inside']);
    expect(keysOf(D, 'bd-dimensions')).toEqual([]);
    expect(keysOf(D)).toEqual([]);
  });
});
