import { describe, it, expect } from 'vitest';
import {
  validateBinParams,
  validateCompartmentSizes,
  maxCompartmentsForInner,
  placedBuildProblem,
} from '@/features/bin-designer/utils/validation';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { GRIDFINITY, DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import type { BinParams, PullTabWall } from '@/features/bin-designer/types';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import { DEFAULT_PULL_TAB, pullTabWallFields } from '@/shared/utils/pullTabPlan';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { expectOk, expectErr } from '@/test/testUtils';

function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...overrides };
}

describe('validateBinParams', () => {
  it('should pass for default params', () => {
    const result = validateBinParams(DEFAULT_BIN_PARAMS);
    expectOk(result);
  });

  describe('dimension ranges', () => {
    it('should reject width below minimum', () => {
      const result = validateBinParams(makeParams({ width: 0.25 }));
      const error = expectErr(result);
      expect(error.code).toBe('DIMENSION_OUT_OF_RANGE');
      expect(error.field).toBe('width');
    });

    it('should reject width above maximum', () => {
      const result = validateBinParams(makeParams({ width: 51, depth: 1 }));
      const error = expectErr(result);
      expect(error.code).toBe('DIMENSION_OUT_OF_RANGE');
    });

    it('should reject depth below minimum', () => {
      const result = validateBinParams(makeParams({ depth: 0 }));
      expectErr(result);
    });

    it('should reject depth above maximum', () => {
      const result = validateBinParams(makeParams({ width: 1, depth: 51 }));
      expectErr(result);
    });

    it('should reject height below minimum', () => {
      const result = validateBinParams(makeParams({ height: 0 }));
      expectErr(result);
    });

    it('should reject height above maximum', () => {
      const result = validateBinParams(makeParams({ height: DESIGNER_CONSTRAINTS.MAX_HEIGHT + 5 }));
      expectErr(result);
    });

    it('should accept valid half-unit dimensions', () => {
      const result = validateBinParams(makeParams({ width: 1.5, depth: 2.5 }));
      expectOk(result);
    });

    it('should reject non-step width', () => {
      const result = validateBinParams(makeParams({ width: 1.3 }));
      const error = expectErr(result);
      expect(error.code).toBe('INVALID_STEP');
    });

    it('should accept fractional heights on the 0.01u grid', () => {
      expectOk(validateBinParams(makeParams({ height: 3.5 })));
      expectOk(validateBinParams(makeParams({ height: 4.37 })));
    });

    it('should reject heights finer than the 0.0001u step', () => {
      const result = validateBinParams(makeParams({ height: 4.37505 }));
      const error = expectErr(result);
      expect(error.code).toBe('INVALID_STEP');
      expect(error.field).toBe('height');
    });

    it('should reject non-finite heights', () => {
      expect(expectErr(validateBinParams(makeParams({ height: NaN }))).field).toBe('height');
      expect(expectErr(validateBinParams(makeParams({ height: Infinity }))).field).toBe('height');
    });

    it('should accept boundary values', () => {
      expectOk(validateBinParams(makeParams({ width: 0.5, depth: 2 })));
      expectOk(validateBinParams(makeParams({ width: 1, depth: 0.5 })));
      expectOk(validateBinParams(makeParams({ width: 8 })));
      // MIN_HEIGHT is 2 (1U = base only, 2U minimum for usable cavity)
      expectOk(validateBinParams(makeParams({ height: 2 })));
      expectOk(validateBinParams(makeParams({ height: 20 })));
    });

    // A spacer is floorless, so the usable-cavity floor doesn't bind —
    // 1u is what shims a stack from an odd to an even total height.
    it('should accept a 1u spacer but not a 1u bin', () => {
      const spacer = { ...DEFAULT_BIN_PARAMS.base, spacer: true };
      expectOk(validateBinParams(makeParams({ height: 1, base: spacer })));

      const error = expectErr(validateBinParams(makeParams({ height: 1 })));
      expect(error.code).toBe('DIMENSION_OUT_OF_RANGE');
      expect(error.field).toBe('height');
    });

    it('should still reject a spacer below 1u', () => {
      const spacer = { ...DEFAULT_BIN_PARAMS.base, spacer: true };
      const error = expectErr(validateBinParams(makeParams({ height: 0, base: spacer })));
      expect(error.code).toBe('DIMENSION_OUT_OF_RANGE');
    });

    it('should accept every half-unit footprint down to 0.5×0.5', () => {
      expectOk(validateBinParams(makeParams({ width: 0.5, depth: 1 })));
      expectOk(validateBinParams(makeParams({ width: 1, depth: 0.5 })));
      expectOk(validateBinParams(makeParams({ width: 0.5, depth: 0.5 })));
    });
  });

  describe('compartment constraints', () => {
    it('should reject cols below minimum', () => {
      const result = validateBinParams(
        makeParams({ compartments: { cols: 0, rows: 1, thickness: 1.2, cells: [] } })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_GRID_OUT_OF_RANGE');
    });

    it('should reject cols above maximum', () => {
      const overMax = DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID + 1;
      const result = validateBinParams(
        makeParams({
          compartments: {
            cols: overMax,
            rows: 1,
            thickness: 1.2,
            cells: Array(overMax)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_GRID_OUT_OF_RANGE');
    });

    it('should reject thickness below minimum', () => {
      const result = validateBinParams(
        makeParams({ compartments: { cols: 2, rows: 1, thickness: 0.5, cells: [0, 1] } })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_THICKNESS_OUT_OF_RANGE');
    });

    it('should reject thickness above maximum', () => {
      const result = validateBinParams(
        makeParams({ compartments: { cols: 2, rows: 1, thickness: 3.0, cells: [0, 1] } })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_THICKNESS_OUT_OF_RANGE');
    });

    it('should accept valid compartment config', () => {
      const result = validateBinParams(
        makeParams({
          compartments: {
            cols: 4,
            rows: 3,
            thickness: 1.2,
            cells: Array(12)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      expectOk(result);
    });

    it('should reject cells array length mismatch', () => {
      const result = validateBinParams(
        makeParams({ compartments: { cols: 3, rows: 2, thickness: 1.2, cells: [0, 1, 2] } })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_CELLS_MISMATCH');
    });
  });

  describe('label tab constraints', () => {
    it('should reject label tab depth out of range', () => {
      const result = validateBinParams(
        makeParams({
          label: { enabled: true, support: 'bracket', depth: 60, width: 100, alignment: 'left' },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('LABEL_TAB_DEPTH_OUT_OF_RANGE');
    });

    it('should reject label tab width out of range', () => {
      const result = validateBinParams(
        makeParams({
          label: { enabled: true, support: 'bracket', depth: 12, width: 110, alignment: 'left' },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('LABEL_TAB_WIDTH_OUT_OF_RANGE');
    });

    it('should accept valid label tab config', () => {
      const result = validateBinParams(
        makeParams({
          label: { enabled: true, support: 'bracket', depth: 12, width: 100, alignment: 'left' },
        })
      );
      expectOk(result);
    });

    it('should accept solid label tab support', () => {
      const result = validateBinParams(
        makeParams({
          label: { enabled: true, support: 'solid', depth: 12, width: 100, alignment: 'left' },
        })
      );
      expectOk(result);
    });

    it('should accept fillet label tab support', () => {
      const result = validateBinParams(
        makeParams({
          label: { enabled: true, support: 'fillet', depth: 12, width: 100, alignment: 'left' },
        })
      );
      expectOk(result);
    });

    it('should reject invalid label tab support', () => {
      const result = validateBinParams(
        makeParams({
          label: {
            enabled: true,
            support: 'invalid' as any,
            depth: 12,
            width: 100,
            alignment: 'left',
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('LABEL_TAB_SUPPORT_INVALID');
    });

    it('should reject invalid label alignment', () => {
      const result = validateBinParams(
        makeParams({
          label: {
            enabled: true,
            support: 'bracket',
            depth: 12,
            width: 100,
            alignment: 'top' as any,
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('LABEL_ALIGNMENT_INVALID');
    });

    it('should skip validation when label disabled', () => {
      const result = validateBinParams(
        makeParams({
          label: { enabled: false, support: 'bracket', depth: 12, width: 100, alignment: 'left' },
        })
      );
      expectOk(result);
    });

    it('should accept label tab at boundary depth values', () => {
      expectOk(
        validateBinParams(
          makeParams({
            label: {
              enabled: true,
              support: 'bracket',
              depth: DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_DEPTH,
              width: 100,
              alignment: 'left',
            },
          })
        )
      );
      expectOk(
        validateBinParams(
          makeParams({
            label: {
              enabled: true,
              support: 'bracket',
              depth: DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_DEPTH,
              width: 100,
              alignment: 'left',
            },
          })
        )
      );
    });

    it('should accept label tab at boundary width values', () => {
      expectOk(
        validateBinParams(
          makeParams({
            label: {
              enabled: true,
              support: 'bracket',
              depth: 12,
              width: DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_WIDTH,
              alignment: 'center',
            },
          })
        )
      );
      expectOk(
        validateBinParams(
          makeParams({
            label: {
              enabled: true,
              support: 'bracket',
              depth: 12,
              width: DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_WIDTH,
              alignment: 'right',
            },
          })
        )
      );
    });

    it('should reject depth just beyond boundary', () => {
      const result = validateBinParams(
        makeParams({
          label: {
            enabled: true,
            support: 'bracket',
            depth: DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_DEPTH + 1,
            width: 100,
            alignment: 'left',
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('LABEL_TAB_DEPTH_OUT_OF_RANGE');
      expect(error.field).toBe('label.depth');
    });

    it('should reject width just beyond boundary', () => {
      const result = validateBinParams(
        makeParams({
          label: {
            enabled: true,
            support: 'bracket',
            depth: 12,
            width: DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_WIDTH + 1,
            alignment: 'left',
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('LABEL_TAB_WIDTH_OUT_OF_RANGE');
      expect(error.field).toBe('label.width');
    });
  });

  describe('magnet depth constraints', () => {
    it('should reject magnet depth below minimum', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDepth: 0.5 },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('MAGNET_HEIGHT_OUT_OF_RANGE');
    });

    it('should reject magnet depth above maximum', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDepth: 5.0 },
        })
      );
      expectErr(result);
    });

    it('should accept valid magnet depth', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDepth: 2.4 },
        })
      );
      expectOk(result);
    });

    it('should reject magnet depth off the 0.1mm grid', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDepth: 2.25 },
        })
      );
      expect(expectErr(result).code).toBe('MAGNET_HEIGHT_INVALID_STEP');
    });

    it('should accept fractional magnet depth on the 0.1mm grid', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDepth: 2.3 },
        })
      );
      expectOk(result);
    });

    it('should accept a magnet diameter on the 0.05mm grid', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet', magnetDiameter: 6.45 },
        })
      );
      expect(expectOk(result).base.magnetDiameter).toBe(6.45);
    });

    it('should not check magnet depth for non-magnet base styles', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'standard', magnetDepth: 99 },
        })
      );
      expectOk(result);
    });

    it('should validate magnet depth for magnet_and_screw style', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet_and_screw', magnetDepth: 0.5 },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('MAGNET_HEIGHT_OUT_OF_RANGE');
    });

    it('should accept valid magnet_and_screw params', () => {
      const result = validateBinParams(
        makeParams({
          base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet_and_screw', magnetDepth: 2.4 },
        })
      );
      expectOk(result);
    });
  });

  describe('compartment size validation', () => {
    it('should reject cols that create too-small compartments', () => {
      // 1-unit bin = 42mm outer, ~39.6mm inner after walls
      // 8 columns = 7 dividers consuming thickness, remaining/8 < 5mm each
      const result = validateBinParams(
        makeParams({
          width: 1,
          depth: 1,
          compartments: {
            cols: 8,
            rows: 1,
            thickness: 1.2,
            cells: Array(8)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_TOO_SMALL');
    });

    it('should reject rows that create too-small compartments', () => {
      const result = validateBinParams(
        makeParams({
          width: 1,
          depth: 1,
          compartments: {
            cols: 1,
            rows: 8,
            thickness: 1.2,
            cells: Array(8)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      const error = expectErr(result);
      expect(error.code).toBe('COMPARTMENT_TOO_SMALL');
    });

    it('should accept reasonable compartment count for bin size', () => {
      // 2-unit bin = 84mm outer, ~81.6mm inner
      // 3 columns of ~26mm each = fine
      const result = validateBinParams(
        makeParams({
          width: 2,
          depth: 2,
          compartments: {
            cols: 3,
            rows: 3,
            thickness: 1.2,
            cells: Array(9)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      expectOk(result);
    });

    it('should accept single-cell compartment', () => {
      const result = validateBinParams(
        makeParams({ compartments: { cols: 1, rows: 1, thickness: 1.2, cells: [0] } })
      );
      expectOk(result);
    });

    it('should account for divider thickness in compartment size', () => {
      // Thick dividers leave less room
      // 1-unit bin (inner ~39.6mm), 7 cols with 6 dividers at 2.0mm = 12mm divider space
      // Remaining: 27.6mm / 7 = ~3.9mm < 5mm min
      const result = validateBinParams(
        makeParams({
          width: 1,
          depth: 1,
          compartments: {
            cols: 7,
            rows: 1,
            thickness: 2.0,
            cells: Array(7)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      expectErr(result);
    });

    it('should allow maximum cols on large bins', () => {
      // 8-unit bin can handle many columns
      const result = validateBinParams(
        makeParams({
          width: 8,
          depth: 8,
          compartments: {
            cols: 8,
            rows: 8,
            thickness: 1.2,
            cells: Array(64)
              .fill(0)
              .map((_, i) => i),
          },
        })
      );
      expectOk(result);
    });
  });

  describe('expanded dimension ranges', () => {
    it('should accept 7-unit width', () => {
      expectOk(validateBinParams(makeParams({ width: 7 })));
    });

    it('should accept 16-unit width', () => {
      expectOk(validateBinParams(makeParams({ width: 16 })));
    });

    it.each([
      [50, 20],
      [32, 32],
      [1, 50],
    ])('should accept %s × %s', (width, depth) => {
      expectOk(validateBinParams(makeParams({ width, depth })));
    });

    it.each([
      [50, 20.5],
      [51, 1],
      [33, 32],
    ])('should reject %s × %s', (width, depth) => {
      expectErr(validateBinParams(makeParams({ width, depth })));
    });

    it('names the footprint when width × depth passes the cap', () => {
      expect(expectErr(validateBinParams(makeParams({ width: 33, depth: 32 }))).code).toBe(
        'FOOTPRINT_TOO_LARGE'
      );
    });

    describe('a pattern or a custom shape', () => {
      const wallPattern = { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true };
      const floorPattern = { enabled: true, pattern: 'round' as const };
      const cellMask = { cols: 34, rows: 4, cells: Array<0 | 1>(34 * 4).fill(1) };

      it.each([
        ['wall pattern', { wallPattern }],
        ['floor pattern', { floorPattern }],
        ['custom shape', { cellMask }],
      ])('rejects a %s on a bin above 16 units', (_label, feature) => {
        const error = expectErr(validateBinParams(makeParams({ width: 17, depth: 2, ...feature })));
        expect(error.code).toBe('PATTERN_SIZE_LIMIT');
      });

      it('accepts a pattern at 16 units', () => {
        expectOk(
          validateBinParams(makeParams({ width: 16, depth: 16, wallPattern, floorPattern }))
        );
      });

      it('accepts a bin above 16 units with every pattern off', () => {
        expectOk(validateBinParams(makeParams({ width: 17, depth: 2 })));
      });
    });

    it('should accept height 15', () => {
      expectOk(validateBinParams(makeParams({ height: 15 })));
    });

    it('should accept the maximum height', () => {
      expectOk(validateBinParams(makeParams({ height: DESIGNER_CONSTRAINTS.MAX_HEIGHT })));
    });

    it('should reject one unit above the maximum height', () => {
      expectErr(validateBinParams(makeParams({ height: DESIGNER_CONSTRAINTS.MAX_HEIGHT + 1 })));
    });

    it('should reject width 50.5', () => {
      expectErr(validateBinParams(makeParams({ width: 50.5, depth: 1 })));
    });
  });
});

const interiorOf = (width: number, depth: number, gridUnitMm: number = GRIDFINITY.GRID_SIZE) =>
  cutoutInterior(makeParams({ width, depth, gridUnitMm, wallThickness: 1.2 }));

describe('validateCompartmentSizes', () => {
  it('returns ok for 1x1 grid (no validation needed)', () => {
    const result = validateCompartmentSizes(interiorOf(1, 1), { cols: 1, rows: 1, thickness: 2.4 });
    expectOk(result);
  });

  it('returns ok for viable grid configuration', () => {
    // 2x2 bin, 3x3 grid, 1.2mm dividers — plenty of space
    const result = validateCompartmentSizes(interiorOf(2, 2), { cols: 3, rows: 3, thickness: 1.2 });
    expectOk(result);
  });

  it('returns error when cols produce too-small cells', () => {
    // 1-unit bin, 8 cols, 1.2mm dividers → cells ~3.9mm wide
    const result = validateCompartmentSizes(interiorOf(1, 1), { cols: 8, rows: 1, thickness: 1.2 });
    const error = expectErr(result);
    expect(error.code).toBe('COMPARTMENT_TOO_SMALL');
    expect(error.field).toBe('compartments.cols');
  });

  it('returns error when rows produce too-small cells', () => {
    // 1-unit bin, 1 col, 8 rows, 1.2mm dividers
    const result = validateCompartmentSizes(interiorOf(1, 1), { cols: 1, rows: 8, thickness: 1.2 });
    const error = expectErr(result);
    expect(error.code).toBe('COMPARTMENT_TOO_SMALL');
    expect(error.field).toBe('compartments.rows');
  });

  it('returns error when thick dividers make cells too small', () => {
    // 1-unit bin, 6 cols, 2.4mm dividers
    const result = validateCompartmentSizes(interiorOf(1, 1), { cols: 6, rows: 1, thickness: 2.4 });
    expectErr(result);
  });

  it('accepts large bin with max grid', () => {
    // 8-unit bin, MAX×MAX compartment grid, 1.2mm dividers
    const max = DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID;
    const result = validateCompartmentSizes(interiorOf(8, 8), {
      cols: max,
      rows: max,
      thickness: 1.2,
    });
    expectOk(result);
  });

  it('takes a cell of exactly the minimum size, and nothing smaller', () => {
    const grid = { cols: 3, rows: 1, thickness: 1 };
    const innerW = 3 * DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE + 2 * grid.thickness;
    expectOk(validateCompartmentSizes({ innerW, innerD: 40 }, grid));
    expectErr(validateCompartmentSizes({ innerW: innerW - 0.1, innerD: 40 }, grid));
  });

  it('counts the grid unit of the design', () => {
    const grid = { cols: 6, rows: 1, thickness: 1.2 };
    expectOk(validateCompartmentSizes(interiorOf(1, 1), grid));
    expectErr(validateCompartmentSizes(interiorOf(1, 1, 30), grid));
  });

  it('includes helpful error message with bin-size suggestion', () => {
    const result = validateCompartmentSizes(interiorOf(0.5, 0.5), {
      cols: 4,
      rows: 1,
      thickness: 1.2,
    });
    const error = expectErr(result);
    expect(error.message).toContain('cell-size limit');
    expect(error.message).toContain('5mm minimum');
    expect(error.message).toMatch(/up to \d+ columns/);
  });

  it('rejects cols less than 1', () => {
    const result = validateCompartmentSizes(interiorOf(2, 2), { cols: 0, rows: 2, thickness: 1.2 });
    const error = expectErr(result);
    expect(error.code).toBe('COMPARTMENT_GRID_INVALID');
    expect(error.field).toBe('compartments.cols');
  });

  it('rejects rows less than 1', () => {
    const result = validateCompartmentSizes(interiorOf(2, 2), { cols: 2, rows: 0, thickness: 1.2 });
    const error = expectErr(result);
    expect(error.code).toBe('COMPARTMENT_GRID_INVALID');
    expect(error.field).toBe('compartments.rows');
  });

  it('rejects a fractional cols, naming only that axis', () => {
    const result = validateCompartmentSizes(interiorOf(2, 2), {
      cols: 2.5,
      rows: 3,
      thickness: 1.2,
    });
    const error = expectErr(result);
    expect(error.code).toBe('COMPARTMENT_GRID_INVALID');
    expect(error.field).toBe('compartments.cols');
    expect(error.message).toBe('Compartment grid columns must be a whole number.');
  });

  it('rejects a fractional rows, naming only that axis', () => {
    const result = validateCompartmentSizes(interiorOf(2, 2), {
      cols: 3,
      rows: 2.5,
      thickness: 1.2,
    });
    const error = expectErr(result);
    expect(error.code).toBe('COMPARTMENT_GRID_INVALID');
    expect(error.field).toBe('compartments.rows');
    expect(error.message).toBe('Compartment grid rows must be a whole number.');
  });

  it('rejects NaN, which the range check alone lets through', () => {
    const error = expectErr(
      validateCompartmentSizes(interiorOf(2, 2), { cols: Number.NaN, rows: 3, thickness: 1.2 })
    );
    expect(error.code).toBe('COMPARTMENT_GRID_INVALID');
    expect(error.field).toBe('compartments.cols');
  });
});

describe('validateBinParams on a bin with an overhang', () => {
  it('divides the cavity that the overhang widens', () => {
    const compartments = { cols: 6, rows: 1, thickness: 1.2, cells: [0, 1, 2, 3, 4, 5] };
    const narrow = makeParams({ width: 0.5, compartments });
    const overhang = { left: 0, right: 21, front: 0, back: 0 };
    expect(expectErr(validateBinParams(narrow)).code).toBe('COMPARTMENT_TOO_SMALL');
    expectOk(validateBinParams({ ...narrow, overhang }));
  });

  it('gives a grid no room for the width that a taper takes back at the floor', () => {
    const grid = (cols: number) => ({
      cols,
      rows: 1,
      thickness: 1.2,
      cells: Array.from({ length: cols }, (_, i) => i),
    });
    const tapered = (cols: number, right: number) =>
      makeParams({
        width: 0.5,
        compartments: grid(cols),
        overhang: {
          left: 0,
          right: 21,
          front: 0,
          back: 0,
          taper: {
            enabled: true,
            profile: 'chamfer',
            bandHeight: 14,
            left: 0,
            right,
            front: 0,
            back: 0,
          },
        },
      });
    expectOk(validateBinParams(tapered(3, 21)));
    expect(expectErr(validateBinParams(tapered(4, 21))).code).toBe('COMPARTMENT_TOO_SMALL');
    expectOk(validateBinParams(tapered(5, 5)));
    expect(expectErr(validateBinParams(tapered(6, 5))).code).toBe('COMPARTMENT_TOO_SMALL');
  });
});

describe('validateBinParams on a bin with pull tabs', () => {
  it('allows the grid that the bin may have without them', () => {
    const compartments = { cols: 6, rows: 1, thickness: 1.2, cells: [0, 1, 2, 3, 4, 5] };
    const pullTab = {
      ...DEFAULT_PULL_TAB,
      ...pullTabWallFields(['left', 'right']),
      enabled: true,
      thickness: 3,
    };
    const tabbed = makeParams({ width: 1, compartments, pullTab });
    expect(cutoutInterior(tabbed).innerW).toBeCloseTo(35.5, 9);
    expectOk(validateBinParams(tabbed));
  });
});

describe('maxCompartmentsForInner', () => {
  // 5mm minimum cell size + thickness gives N*(5+t) - t ≤ inner ⇒ N ≤ (inner+t)/(5+t)
  // These cases lock down the inverse-math formula since the validator error
  // message surfaces the result to end users.
  it('returns 1 when inner span is smaller than minimum cell size', () => {
    expect(maxCompartmentsForInner(4, 1.2)).toBe(1);
  });

  it('returns 1 when inner span exactly equals minimum cell size', () => {
    expect(maxCompartmentsForInner(5, 1.2)).toBe(1);
  });

  it('returns 2 when inner span comfortably fits two cells with one divider', () => {
    // 2 cells × 5mm + 1 divider × 1.2mm = 11.2mm minimum
    // Use 11.3 to stay off the IEEE-754 boundary (the helper makes no
    // epsilon-rounding guarantees, only the floor of the literal ratio).
    expect(maxCompartmentsForInner(11.3, 1.2)).toBe(2);
    // Just under should still be 1
    expect(maxCompartmentsForInner(11.1, 1.2)).toBe(1);
  });

  it('scales linearly with inner span for a fixed thickness', () => {
    // 1 unit (40mm inner ≈ 1×42 - tolerance - 2*0.95): 5+5+5+5+5+5 = 30, with 5 dividers @1.2 = 36 → fits 6
    expect(maxCompartmentsForInner(40, 1.2)).toBe(6);
    // 2 units (~83mm inner): can fit ~13 columns
    expect(maxCompartmentsForInner(83, 1.2)).toBe(13);
  });

  it('thicker dividers reduce the max count', () => {
    // 40mm inner with 0.4mm dividers ⇒ floor(40.4 / 5.4) = 7
    expect(maxCompartmentsForInner(40, 0.4)).toBe(7);
    // 40mm inner with 2.4mm dividers ⇒ floor(42.4 / 7.4) = 5
    expect(maxCompartmentsForInner(40, 2.4)).toBe(5);
  });

  it('clamps to at least 1 for degenerate inputs', () => {
    expect(maxCompartmentsForInner(0, 1.2)).toBe(1);
    expect(maxCompartmentsForInner(-10, 1.2)).toBe(1);
    expect(maxCompartmentsForInner(50, 0)).toBe(10); // 0-thickness edge case
  });
});

describe('validator surfaces the suggested-cap in the error message', () => {
  // Direct check: a known-tight bin should produce a specific suggested count.
  // Locks the message-rendering path (helper → message) against future refactors.
  it('reports the same N that maxCompartmentsForInner computes', () => {
    // 1×1 bin = ~40mm inner; with 1.2mm dividers, 6 cols max per the helper.
    // Request 12 cols → should fail with "...up to 6 columns."
    const result = validateCompartmentSizes(interiorOf(1, 1), {
      cols: 12,
      rows: 1,
      thickness: 1.2,
    });
    const error = expectErr(result);
    expect(error.message).toContain('up to 6 columns');
  });
});

describe('placedBuildProblem', () => {
  const base = (overrides: Partial<BinParams['base']>): BinParams['base'] => ({
    ...DEFAULT_BIN_PARAMS.base,
    ...overrides,
  });

  it('refuses a body that does not clear its socket', () => {
    const spacer = { base: base({ spacer: true }), height: 1 };
    expect(placedBuildProblem(makeParams(spacer))).toBeNull();
    expect(placedBuildProblem(makeParams({ ...spacer, heightUnitMm: 3 }))).toBe('height');
    expect(placedBuildProblem(makeParams({ height: 2, heightUnitMm: 4 }))).toBeNull();
    expect(placedBuildProblem(makeParams({ height: 2, heightUnitMm: 1 }))).toBe('height');
  });

  it('takes any height for a base with no socket and for a base-only bin', () => {
    const flat = { base: base({ style: 'flat' }), height: 2, heightUnitMm: 1 };
    expect(placedBuildProblem(makeParams(flat))).toBeNull();
    const tile = { base: base({ tile: true }), height: 1, heightUnitMm: 1 };
    expect(placedBuildProblem(makeParams(tile))).toBeNull();
  });

  it('refuses a bin with a socket that is too narrow for a foot', () => {
    const narrow = { width: 0.5, height: 4, gridUnitMm: 15, base: base({ solid: true }) };
    expect(placedBuildProblem(makeParams(narrow))).toBe('feet');
    expect(placedBuildProblem(makeParams({ ...narrow, gridUnitMm: 16 }))).toBeNull();
    expect(placedBuildProblem(makeParams({ ...narrow, width: 1 }))).toBeNull();
    const turned = { ...narrow, width: 2, depth: 0.5, gridUnitMm: 42, gridUnitMmY: 15 };
    expect(placedBuildProblem(makeParams(turned))).toBe('feet');
    const flat = { ...narrow, base: base({ solid: true, style: 'flat' }) };
    expect(placedBuildProblem(makeParams(flat))).toBeNull();
    const halves = { ...narrow, base: base({ solid: true, halfSockets: true }) };
    expect(placedBuildProblem(makeParams(halves))).toBeNull();
  });

  it('refuses a custom shape whose only cells are too narrow for a foot', () => {
    const strip = { width: 1.5, height: 4, base: base({ solid: true }) };
    const cellMask: CellMask = { cols: 3, rows: 2, cells: [0, 0, 1, 0, 0, 1] };
    expect(placedBuildProblem(makeParams({ ...strip, gridUnitMm: 15 }))).toBeNull();
    expect(placedBuildProblem(makeParams({ ...strip, cellMask, gridUnitMm: 15 }))).toBe('feet');
    expect(placedBuildProblem(makeParams({ ...strip, cellMask, gridUnitMm: 16 }))).toBeNull();
  });

  it('refuses a wall no higher than the floor inside it', () => {
    const low = { height: 2, heightUnitMm: 3, base: base({ stackingLip: false }) };
    expect(placedBuildProblem(makeParams(low))).toBe('height');
    expect(placedBuildProblem(makeParams({ ...low, extraWallHeightMm: 2 }))).toBeNull();
    expect(placedBuildProblem(makeParams({ ...low, heightUnitMm: 4 }))).toBeNull();
    const solid = { ...low, base: base({ stackingLip: false, solid: true }) };
    expect(placedBuildProblem(makeParams(solid))).toBeNull();
  });

  it('refuses an open floor only where it would stand above the wall', () => {
    const lite = { height: 2, base: base({ lightweight: true, lightweightMode: 'interior' }) };
    expect(placedBuildProblem(makeParams({ ...lite, heightUnitMm: 3 }))).toBe('height');
    expect(placedBuildProblem(makeParams({ ...lite, heightUnitMm: 3.5 }))).toBeNull();
  });

  it('takes a nesting bin whose floor lies on the bed, under the wall', () => {
    const tray = { ...DEFAULT_TRAY_BOTTOM, attachment: 'magnetic' as const, floorAtBed: true };
    const nesting = {
      base: base({ style: 'lid', stackingLip: false, trayBottom: tray }),
      height: 2,
      heightUnitMm: 1,
      wallThickness: 2.4,
    };
    expect(placedBuildProblem(makeParams(nesting))).toBeNull();
    const raised = {
      ...nesting,
      base: base({ ...nesting.base, trayBottom: { ...tray, floorAtBed: false } }),
    };
    expect(placedBuildProblem(makeParams(raised))).toBe('height');
  });

  it('refuses pockets that have no fill left to be cut from', () => {
    const cutouts = [createDefaultCutout('c1', 'circle', 5, 5, 10, 10)];
    const cutoutConfig = { ...DEFAULT_BIN_PARAMS.cutoutConfig, topOffset: 20 };
    const block = { height: 6, base: base({ solid: true }), cutoutConfig, cutouts };
    expect(placedBuildProblem(makeParams(block))).toBeNull();
    expect(placedBuildProblem(makeParams({ ...block, heightUnitMm: 3 }))).toBe('height');
    // 0.5 mm of fill: less than the floor a pocket keeps under it, but enough for a through cut.
    const thin = { ...block, heightUnitMm: 25.25 / 6 };
    expect(placedBuildProblem(makeParams(thin))).toBe('height');
    const through = cutouts.map((cutout) => ({ ...cutout, depthMode: 'through' as const }));
    expect(placedBuildProblem(makeParams({ ...thin, cutouts: through }))).toBeNull();
    const text = cutouts.map((cutout) => ({ ...cutout, shape: 'text' as const, label: 'M3' }));
    expect(placedBuildProblem(makeParams({ ...thin, cutouts: text }))).toBeNull();
    // An imprint goes on down into the feet.
    const imprint = cutouts.map((cutout) => ({ ...cutout, shape: 'mesh' as const }));
    expect(placedBuildProblem(makeParams({ ...thin, cutouts: imprint }))).toBeNull();
    const hidden = cutouts.map((cutout) => ({ ...cutout, hidden: true }));
    const unseen = { ...block, heightUnitMm: 3, cutouts: hidden };
    expect(placedBuildProblem(makeParams(unseen))).toBeNull();
  });

  describe('dividers', () => {
    const columns = (count: number): BinParams['compartments'] => ({
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: count,
      cells: Array.from({ length: count }, (_, i) => i),
    });

    it('refuses cells under two dividers wide, and takes smaller ones than a new grid may have', () => {
      const small = { width: 1, compartments: columns(4) };
      const inertTile = { ...small, gridUnitMm: 8, base: base({ style: 'flat', tile: true }) };
      expect(placedBuildProblem(makeParams(inertTile))).toBe('compartments');
      expect(placedBuildProblem(makeParams({ ...small, gridUnitMm: 8 }))).toBe('compartments');
      expect(placedBuildProblem(makeParams({ ...small, gridUnitMm: 20 }))).toBeNull();
    });

    it('refuses cells that are too small only along the axis with no divider', () => {
      const thick = { wallThickness: 2.4, compartments: { ...columns(2), thickness: 2.4 } };
      const strip = { ...thick, width: 2, depth: 0.5, gridUnitMm: 42 };
      expect(placedBuildProblem(makeParams({ ...strip, gridUnitMmY: 20 }))).toBe('compartments');
      expect(placedBuildProblem(makeParams({ ...strip, gridUnitMmY: 21 }))).toBeNull();
    });

    it('measures the interior that the bin gets: its pull tabs and overhang, but no overhang on a custom shape', () => {
      const strip = { width: 1, depth: 1, gridUnitMm: 13, compartments: columns(3) };
      const overhang = { left: 4, right: 4, front: 0, back: 0 };
      const small = { ...strip, gridUnitMm: 10 };
      expect(placedBuildProblem(makeParams(small))).toBe('compartments');
      expect(placedBuildProblem(makeParams({ ...small, overhang }))).toBeNull();
      expect(placedBuildProblem(makeParams(strip))).toBeNull();
      const walls: PullTabWall[] = ['left'];
      const pullTab = { ...DEFAULT_PULL_TAB, enabled: true, walls, thickness: 4 };
      expect(placedBuildProblem(makeParams({ ...strip, pullTab }))).toBe('compartments');
    });

    it('takes narrow cells in compartments wide enough to cut from the body', () => {
      const pair = { ...columns(4), cells: [0, 0, 1, 1] };
      const merged = { width: 2, depth: 2, gridUnitMm: 8, compartments: pair };
      expect(placedBuildProblem(makeParams(merged))).toBeNull();
      // A divider that stops short is a wall on the floor, which needs wider cells.
      const short = { ...merged, compartments: { ...pair, dividerHeight: 5 } };
      expect(placedBuildProblem(makeParams(short))).toBe('compartments');
      expect(placedBuildProblem(makeParams({ ...merged, extraWallHeightMm: 4 }))).toBe(
        'compartments'
      );
    });

    it('takes a grid that gives the bin no dividers', () => {
      const small = { width: 1, gridUnitMm: 8, compartments: columns(4) };
      const merged = { ...columns(4), cells: [0, 0, 0, 0] };
      expect(placedBuildProblem(makeParams({ ...small, compartments: merged }))).toBeNull();
      expect(placedBuildProblem(makeParams({ ...small, base: base({ solid: true }) }))).toBeNull();
      expect(placedBuildProblem(makeParams({ ...small, style: 'slotted' }))).toBeNull();
    });
  });

  it('refuses a hollow bin whose walls leave no cavity', () => {
    const tiny = { width: 1, depth: 1, gridUnitMm: 2, wallThickness: 1.2 };
    expect(placedBuildProblem(makeParams(tiny))).toBe('compartments');
    expect(placedBuildProblem(makeParams({ ...tiny, gridUnitMm: 20 }))).toBeNull();
    expect(placedBuildProblem(makeParams({ ...tiny, base: base({ solid: true }) }))).toBeNull();
    const overhang = { left: 2, right: 2, front: 2, back: 2 };
    expect(placedBuildProblem(makeParams({ ...tiny, overhang }))).toBeNull();
    const cellMask = {
      cols: 2,
      rows: 2,
      cells: [1, 1, 1, 0] as (0 | 1)[],
    };
    expect(placedBuildProblem(makeParams({ ...tiny, overhang, cellMask }))).toBe('compartments');
  });
});
