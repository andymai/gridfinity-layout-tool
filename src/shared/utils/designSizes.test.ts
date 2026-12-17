import { describe, it, expect } from 'vitest';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { resolveTrayBottomInputs } from '@/features/generation/worker/generators/trayBottomInputs';
import { safeSectionRect } from '@/shared/generation/generatorConstants';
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
      // A cut cavity leaves its dividers as tall as the wall.
      expect(sizes.tops.dividers).toBeCloseTo(
        dim.compartmentsBakedIntoShell
          ? dim.wallTopZ
          : dim.baseOffsetZ +
              resolveCompartmentDividerHeight(
                params.compartments.dividerHeight,
                dim.interiorHeight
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
    if (params.label.enabled && layout !== null && builtTabs) {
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

  it('puts full-height dividers at the wall top, and default tabs under the lip taper', () => {
    const { tops } = designSizes(labelled);
    expect(tops.dividers).toBe(tops.wall);
    expect(tops.tabs).toBeCloseTo(tops.wall - 0.7, 6);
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

  it('puts the lid above the lip, and gives no lid for a sliding one', () => {
    const lid = designSizes(lidded).lid;
    expect(lid?.aboveLip).toBeGreaterThan(0);
    const slide = { ...lidded, lid: { ...lidded.lid, attachment: 'slide' as const } };
    expect(designSizes(slide).lid).toBeNull();
  });
});
