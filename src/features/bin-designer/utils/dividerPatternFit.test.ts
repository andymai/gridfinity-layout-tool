import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { assessDividerPatternFit } from './dividerPatternFit';

function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 3,
    height: 6,
    wallPattern: { enabled: true, pattern: 'honeycomb', dividers: true },
    compartments: { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 1.2 },
    ...overrides,
  };
}

describe('assessDividerPatternFit', () => {
  it('reports a full fit on a roomy multi-compartment bin', () => {
    expect(assessDividerPatternFit(makeParams())).toBe('full');
  });

  it('is unavailable until both the pattern and the option are on', () => {
    expect(
      assessDividerPatternFit(
        makeParams({ wallPattern: { enabled: true, pattern: 'honeycomb', dividers: false } })
      )
    ).toBe('unavailable');
    expect(
      assessDividerPatternFit(
        makeParams({ wallPattern: { enabled: false, pattern: 'honeycomb', dividers: true } })
      )
    ).toBe('unavailable');
  });

  it('is unavailable with no dividers to pattern', () => {
    expect(
      assessDividerPatternFit(makeParams({ compartments: DEFAULT_BIN_PARAMS.compartments }))
    ).toBe('unavailable');
  });

  it('is unavailable on solid bins', () => {
    expect(
      assessDividerPatternFit(makeParams({ base: { ...DEFAULT_BIN_PARAMS.base, solid: true } }))
    ).toBe('unavailable');
    expect(assessDividerPatternFit(makeParams({ style: 'solid' }))).toBe('unavailable');
  });

  it('assesses a slotted bin against its removable pieces', () => {
    const slotted = makeParams({
      style: 'slotted',
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: false, pitch: 20 },
      },
    });
    expect(assessDividerPatternFit(slotted)).toBe('full');
  });

  it('counts insert-mode short pieces, not just the spanning ones', () => {
    const slotted = (crossStyle: 'insert' | 'lap', pitch: number): BinParams =>
      makeParams({
        width: 6,
        depth: 6,
        style: 'slotted',
        // Thick enough for face receptacles, which is what lets 'insert' resolve.
        dividerPieces: { ...DEFAULT_BIN_PARAMS.dividerPieces, thickness: 2.4 },
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          crossStyle,
          x: { enabled: true, pitch },
          y: { enabled: true, pitch },
        },
      });

    // Insert mode emits short per-compartment pieces; at this pitch they are
    // too small to carry an element while the spanning pieces easily are. Lap
    // mode produces no short pieces at all, so the same bin comes out full —
    // the contrast is what proves the short spans are actually being counted.
    expect(assessDividerPatternFit(slotted('insert', 20))).toBe('partial');
    expect(assessDividerPatternFit(slotted('lap', 20))).toBe('full');

    // Widen the compartments and the short pieces fit too.
    expect(assessDividerPatternFit(slotted('insert', 40))).toBe('full');
  });

  it('is unavailable on a slotted bin with no slots enabled', () => {
    expect(
      assessDividerPatternFit(
        makeParams({
          style: 'slotted',
          slotConfig: {
            ...DEFAULT_BIN_PARAMS.slotConfig,
            x: { enabled: false, pitch: 20 },
            y: { enabled: false, pitch: 20 },
          },
        })
      )
    ).toBe('unavailable');
  });

  describe('a custom divider grid', () => {
    const custom = (
      customGrid: { cols: number; rows: number; cells: number[] },
      [x, y]: readonly [boolean, boolean]
    ): BinParams =>
      makeParams({
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: x, pitch: 20 },
          y: { enabled: y, pitch: 20 },
          layout: 'custom',
          customGrid,
        },
      });

    it.each([
      [false, false],
      [true, false],
      [true, true],
    ] as const)('is read from its pieces with the directions %j and %j', (x, y) => {
      const roomy = { cols: 2, rows: 1, cells: [0, 1] };
      expect(assessDividerPatternFit(custom(roomy, [x, y]))).toBe('full');
      // One long piece, and one that ends against it a tenth of the bin further on.
      const cells = Array.from({ length: 20 }, (_, i) => (i === 0 ? 0 : i % 10 === 0 ? 2 : 1));
      expect(assessDividerPatternFit(custom({ cols: 10, rows: 2, cells }, [x, y]))).toBe('partial');
      const merged = { cols: 2, rows: 2, cells: [0, 0, 0, 0] };
      expect(assessDividerPatternFit(custom(merged, [x, y]))).toBe('unavailable');
    });
  });

  it.each(['standard', 'slotted'] as const)(
    'measures the dividers of a %s bin over its overhang',
    (style) => {
      const grid = { cols: 2, rows: 2, cells: [0, 1, 0, 2] };
      const narrow = makeParams({
        width: 1,
        depth: 2,
        style,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...grid },
        slotConfig: { ...DEFAULT_BIN_PARAMS.slotConfig, layout: 'custom', customGrid: grid },
      });
      expect(assessDividerPatternFit(narrow)).toBe('partial');
      const overhang = { enabled: true, left: 0, right: 10, front: 0, back: 0 };
      expect(assessDividerPatternFit({ ...narrow, overhang })).toBe('full');
    }
  );

  it('is unavailable when the grid has no wall thickness', () => {
    expect(
      assessDividerPatternFit(
        makeParams({
          compartments: { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 0 },
        })
      )
    ).toBe('unavailable');
  });

  it('reports none when the dividers are too short for a band', () => {
    expect(
      assessDividerPatternFit(
        makeParams({
          compartments: {
            cols: 2,
            rows: 2,
            cells: [0, 1, 2, 3],
            thickness: 1.2,
            dividerHeight: 4,
          },
        })
      )
    ).toBe('none');
  });

  it('reports none when a short bin leaves no band at all', () => {
    expect(assessDividerPatternFit(makeParams({ height: 1 }))).toBe('none');
  });

  it('reports partial when the long dividers fit but the short ones do not', () => {
    // 1 wide x 2 deep on an 8x2 grid. One compartment fills columns 0-6 across
    // both rows, and the last column is split in two. That leaves a column
    // divider spanning the full ~81mm depth (fits) and a row divider spanning a
    // single ~4.9mm cell (too short for a hex plus its junction margins).
    const params = makeParams({
      width: 1,
      depth: 2,
      compartments: {
        cols: 8,
        rows: 2,
        cells: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 2],
        thickness: 1.2,
      },
    });
    expect(assessDividerPatternFit(params)).toBe('partial');
  });

  it('does not report partial when every divider has the same room', () => {
    const params = makeParams({
      width: 4,
      depth: 4,
      compartments: { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 1.2 },
    });
    expect(assessDividerPatternFit(params)).toBe('full');
  });

  it('scales with the pattern: a bolder scale needs more room', () => {
    const fine = makeParams({
      width: 1,
      depth: 2,
      compartments: { cols: 1, rows: 2, cells: [0, 1], thickness: 1.2 },
      wallPattern: { enabled: true, pattern: 'honeycomb', dividers: true, scale: 0 },
    });
    const bold: BinParams = {
      ...fine,
      wallPattern: { enabled: true, pattern: 'honeycomb', dividers: true, scale: 1 },
    };
    const order = { unavailable: -1, none: 0, partial: 1, full: 2 } as const;
    expect(order[assessDividerPatternFit(bold)]).toBeLessThanOrEqual(
      order[assessDividerPatternFit(fine)]
    );
  });
});
