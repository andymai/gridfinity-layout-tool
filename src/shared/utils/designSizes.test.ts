import { describe, it, expect } from 'vitest';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { resolveTrayBottomInputs } from '@/features/generation/worker/generators/trayBottomInputs';
import { safeSectionRect } from '@/shared/generation/generatorConstants';
import { LABEL_TAB_LIP_HEIGHT_DEFAULT_MM } from '@/shared/constants/labelPlates';
import { LID_FIT_CLEARANCE, resolveTileFloorThickness } from '@/shared/types/bin';
import { slantTopOffsetMm } from '@/shared/utils/slantPlan';
import { interiorReliefActive } from '@/shared/utils/lidInteriorRelief';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types';
import type { BaseConfig, BinParams } from '@/features/bin-designer/types';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { designSizes } from './designSizes';

function withBase(base: Partial<BaseConfig>, rest: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...rest, base: { ...DEFAULT_BIN_PARAMS.base, ...base } };
}

const twoCells = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] };
const divided: BinParams = { ...DEFAULT_BIN_PARAMS, compartments: twoCells };
const labelled: BinParams = { ...divided, label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } };
const nesting = withBase({
  style: 'lid',
  trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
});
const eightRows = {
  ...DEFAULT_BIN_PARAMS.compartments,
  cols: 1,
  rows: 8,
  cells: [0, 1, 2, 3, 4, 5, 6, 7],
};
const tabsTooDeep: BinParams = {
  ...labelled,
  compartments: eightRows,
  label: { ...labelled.label, depth: 12 },
};
const slanted = {
  ...DEFAULT_BIN_PARAMS,
  height: 3,
  slant: { side: 'right', angleDeg: 45 },
} as BinParams;
const halfMask: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  cellMask: { cols: 4, rows: 4, cells: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0] },
};
const lidded: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
};

describe('designSizes matches the generator pipeline', () => {
  const cases: Array<[string, BinParams]> = [
    ['default socketed bin with a lip', DEFAULT_BIN_PARAMS],
    ['no stacking lip', withBase({ stackingLip: false })],
    ['flat base', withBase({ style: 'flat' })],
    ['tray base', withBase({ style: 'lid' })],
    [
      'tray base, magnets',
      withBase({
        style: 'lid',
        trayBottom: {
          ...DEFAULT_TRAY_BOTTOM,
          attachment: 'magnetic',
          retentionMagnet: DEFAULT_BIN_PARAMS.lid.retentionMagnet,
        },
      }),
    ],
    ['low-profile feet', withBase({ lowProfile: true })],
    ['detachable feet', withBase({ feet: 'detachable' })],
    ['base-only', withBase({ tile: true }, { height: 1 })],
    ['exterior-wall collar', { ...labelled, extraWallHeightMm: 8 }],
    ['taller height unit', { ...labelled, heightUnitMm: 10, height: 5 }],
    [
      'an overhang',
      { ...labelled, overhang: { left: 3, right: 5, front: 2, back: 4, feet: false } },
    ],
    ['dividers', divided],
    ['low dividers', { ...divided, compartments: { ...twoCells, dividerHeight: 12 } }],
    ['label tabs', labelled],
    ['label tabs dropped', { ...labelled, label: { ...labelled.label, height: 20 } }],
    ['label tabs deeper than each compartment', tabsTooDeep],
    ['a Nesting base', nesting],
    [
      'a Nesting base with the slotted style',
      { ...nesting, style: 'slotted', compartments: twoCells },
    ],
    ['labels on a solid body', withBase({ solid: true }, { label: labelled.label })],
    [
      'a raised compartment floor',
      { ...divided, compartments: { ...twoCells, floorRaises: [5, null] } },
    ],
    ['a lid', lidded],
    ['a lid with a stack grid', { ...lidded, lid: { ...lidded.lid, stackableTop: true } }],
  ];

  it.each(cases)('%s', (_name, params) => {
    const dim = createInitialContext(params).dimensions;
    const sizes = designSizes(params);

    expect(sizes.tops.wall).toBeCloseTo(dim.wallTopZ, 6);
    if (params.base.stackingLip) expect(sizes.tops.lip).toBeCloseTo(dim.lipTopZ, 6);
    else expect(sizes.tops.lip).toBeNull();
    if (sizes.cavity !== null) {
      expect(sizes.cavity.width).toBeLessThanOrEqual(dim.innerW + 1e-6);
      expect(sizes.outer.width - sizes.cavity.width).toBeGreaterThanOrEqual(
        2 * params.wallThickness - 1e-6
      );
    }
    expect(sizes.outer.width).toBeCloseTo(dim.innerW + 2 * params.wallThickness, 6);
    expect(sizes.outer.depth).toBeCloseTo(dim.innerD + 2 * params.wallThickness, 6);

    if (sizes.tops.dividers !== null) {
      expect(sizes.tops.dividers).toBeCloseTo(
        dim.baseOffsetZ +
          resolveCompartmentDividerHeight(
            params.compartments.dividerHeight,
            dim.interiorHeight,
            params.base.stackingLip
          ),
        6
      );
    }
    const layout = planLabelTabLayout(
      params,
      dim.innerW,
      dim.innerD,
      dim.interiorHeight,
      params.wallThickness
    );
    const builtTabs = layout?.plannedRows.some((row) => row.slots.length > 0) ?? false;
    if (params.label.enabled && layout !== null && builtTabs && !params.base.solid) {
      expect(sizes.tops.tabs).toBeCloseTo(dim.baseOffsetZ + layout.dims.shelfTopZ, 6);
    } else {
      expect(sizes.tops.tabs).toBeNull();
    }

    if (sizes.lid !== null) {
      const lid = resolveLidInputs(params);
      expect(sizes.lid.width).toBeCloseTo(lid.lidOuterW, 6);
      expect(sizes.lid.depth).toBeCloseTo(lid.lidOuterD, 6);
      expect(sizes.lid.cornerRadius).toBeCloseTo(lid.lidCornerR, 6);
      expect(sizes.lid.plateThickness).toBeCloseTo(lid.topThickness, 6);
    }
  });
});

describe('designSizes', () => {
  it('gives each part that the bin builds, and only those', () => {
    expect(designSizes(DEFAULT_BIN_PARAMS).tops.dividers).toBeNull();
    expect(designSizes(divided).tops.dividers).not.toBeNull();
    expect(designSizes(labelled).tops.tabs).not.toBeNull();
    expect(designSizes(DEFAULT_BIN_PARAMS).lid).toBeNull();
    expect(designSizes(lidded).lid).not.toBeNull();
    expect(designSizes({ ...divided, style: 'slotted' }).tops.dividers).toBeNull();
    expect(designSizes({ ...labelled, style: 'slotted' }).tops.tabs).toBeNull();
    expect(designSizes(withBase({ solid: true })).cavity).toBeNull();
  });

  it('puts Auto dividers and default tabs under the lip taper, and typed dividers at the wall top', () => {
    const { tops } = designSizes(labelled);
    expect(tops.dividers).toBeCloseTo(tops.wall - 0.7, 6);
    expect(tops.tabs).toBeCloseTo(tops.wall - 0.7, 6);

    const typed = { ...divided, compartments: { ...twoCells, dividerHeight: 999 } };
    expect(designSizes(typed).tops.dividers).toBeCloseTo(tops.wall, 6);
    const lipless = designSizes(withBase({ stackingLip: false }, { compartments: twoCells }));
    expect(lipless.tops.dividers).toBeCloseTo(lipless.tops.wall, 6);
  });

  it('gives no divider top when Auto dividers end inside the floor', () => {
    const short = withBase(
      { lowProfile: true },
      { height: 2, heightUnitMm: 3, wallThickness: 2, compartments: twoCells }
    );
    expect(designSizes(short).tops.dividers).toBeNull();
  });

  it('gives the box corner radius, less the wall inside', () => {
    const sizes = designSizes(DEFAULT_BIN_PARAMS);
    expect(sizes.outer.cornerRadius).toBeCloseTo(3.75, 6);
    expect(sizes.cavity?.cornerRadius).toBeCloseTo(3.75 - DEFAULT_BIN_PARAMS.wallThickness, 6);
    expect(designSizes({ ...DEFAULT_BIN_PARAMS, wallThickness: 4 }).cavity?.cornerRadius).toBe(0);
  });

  it('gives no tab top when every tab is too deep for its compartment', () => {
    expect(designSizes(tabsTooDeep).tops.tabs).toBeNull();
  });

  it('gives a Nesting base the size and the corner of the mouth that the floor cuts', () => {
    const inputs = resolveTrayBottomInputs(nesting);
    const mouth = safeSectionRect(
      inputs.lidOuterW - 2 * inputs.cavityInset,
      inputs.lidOuterD - 2 * inputs.cavityInset,
      inputs.lidCornerR - inputs.cavityInset
    );
    const cavity = designSizes(nesting).cavity;
    expect(cavity?.width).toBeCloseTo(mouth.width, 6);
    expect(cavity?.depth).toBeCloseTo(mouth.depth, 6);
    expect(cavity?.cornerRadius).toBeCloseTo(mouth.radius, 6);
  });

  it('gives a Nesting base with the slotted style its fixed dividers, as the generator builds', () => {
    const { tops } = designSizes({ ...nesting, style: 'slotted', compartments: twoCells });
    expect(tops.dividers).toBeCloseTo(tops.wall - 0.7, 6);
  });

  it('gives no tab for a solid body, which builds none', () => {
    const solid = withBase({ solid: true }, { label: labelled.label, compartments: twoCells });
    expect(designSizes(solid).tops.tabs).toBeNull();
  });

  it('gives the raised compartment floors above the base floor', () => {
    const raised = { ...divided, compartments: { ...twoCells, floorRaises: [5, 3] } };
    const { tops, cavity } = designSizes(raised);
    expect(tops.floor).toBe(7);
    expect(tops.raisedFloors).toEqual({ lowest: 10, highest: 12 });
    // Every compartment is raised, so the cavity starts at the lowest raised floor.
    expect(cavity?.height).toBeCloseTo((designSizes(divided).cavity?.height ?? NaN) - 3, 6);
    expect(designSizes(divided).tops.raisedFloors).toBeNull();
  });

  it('counts an overhang in the cavity, as the build cuts it', () => {
    const square = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2 };
    const over = { ...square, overhang: { left: 4, right: 4, front: 4, back: 4, feet: false } };
    const plain = designSizes(square).cavity;
    expect(designSizes(over).cavity?.width).toBeCloseTo((plain?.width ?? NaN) + 8, 6);
    expect(designSizes(over).cavity?.depth).toBeCloseTo((plain?.depth ?? NaN) + 8, 6);
  });

  it('gives the top of the retaining rim over a tab with a lip', () => {
    const lipped = { ...labelled, label: { ...labelled.label, lip: true } };
    const { tops } = designSizes(lipped);
    expect(tops.tabRims).toBeCloseTo((tops.tabs ?? NaN) + LABEL_TAB_LIP_HEIGHT_DEFAULT_MM, 6);
    expect(designSizes(labelled).tops.tabRims).toBeNull();
  });

  it('counts the lean of a slanted bin, and keeps the corner of its upright section', () => {
    const { outer, lid } = designSizes({
      ...slanted,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
    });
    expect(outer.lean).toBeCloseTo(slantTopOffsetMm(slanted), 6);
    expect(outer.width).toBeCloseTo(83.5 + slantTopOffsetMm(slanted), 6);
    expect(outer.depth).toBeCloseTo(83.5, 6);
    expect(outer.cornerRadius).toBeCloseTo(3.75, 6);
    // A slanted bin takes no lid.
    expect(lid).toBeNull();
  });

  it('leans a base-only tile by its slab, which is all that the shear moves', () => {
    const tile = withBase({ tile: true }, { height: 1, wallThickness: 1.2, slant: slanted.slant });
    const { outer } = designSizes(tile);
    const slab = resolveTileFloorThickness(1.2);
    expect(outer.lean).toBeCloseTo(slab, 6);
    expect(outer.width).toBeCloseTo(83.5 + slab, 6);
  });

  it('gives no divider top while the lid relief cuts into the dividers', () => {
    const relieved = {
      ...divided,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, relieveInterior: true },
    };
    expect(interiorReliefActive(relieved)).toBe(true);
    expect(designSizes(relieved).tops.dividers).toBeNull();
  });

  it('sizes a shaped footprint by its filled cells, with no single corner', () => {
    const { outer, lid } = designSizes({
      ...halfMask,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
    });
    expect(outer.width).toBeCloseTo(41.5, 6);
    expect(outer.depth).toBeCloseTo(83.5, 6);
    expect(outer.cornerRadius).toBeNull();
    expect(lid?.width).toBeCloseTo(42 - 2 * LID_FIT_CLEARANCE, 6);
    expect(lid?.depth).toBeCloseTo(84 - 2 * LID_FIT_CLEARANCE, 6);
    expect(lid?.cornerRadius).toBeNull();
  });

  it('leaves the cavity corner to a fillet larger than the shell corner', () => {
    expect(designSizes({ ...divided, interiorFilletMm: 5 }).cavity?.cornerRadius).toBeNull();
    expect(designSizes({ ...divided, interiorFilletMm: 2 }).cavity?.cornerRadius).toBeCloseTo(
      2.55,
      6
    );
  });

  it("gives a small lid the corner that the lid's outline clamps", () => {
    const small: BinParams = {
      ...lidded,
      width: 0.5,
      depth: 0.5,
      gridUnitMm: 18,
    };
    const inputs = resolveLidInputs(small);
    const outline = safeSectionRect(inputs.lidOuterW, inputs.lidOuterD, inputs.lidCornerR);
    expect(designSizes(small).lid?.cornerRadius).toBeCloseTo(outline.radius, 6);
    expect(outline.radius).toBeLessThan(inputs.lidCornerR);
  });

  it('puts the lid above the lip, and gives no lid for a sliding one', () => {
    const lid = designSizes(lidded).lid;
    expect(lid?.aboveLip).toBeGreaterThan(0);
    const slide = { ...lidded, lid: { ...lidded.lid, attachment: 'slide' as const } };
    expect(designSizes(slide).lid).toBeNull();
  });
});
