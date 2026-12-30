import { describe, it, expect } from 'vitest';
import { planLabelSockets, planLabelPlates } from './labelSocketPlan';
import type { BinParams, CompartmentConfig, LabelTabConfig } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { cutInterior } from '@/test/cutInterior';

const CLEARANCE = 0.3;

function grid(
  cols: number,
  rows: number,
  cells: number[],
  extra?: Partial<CompartmentConfig>
): CompartmentConfig {
  return { cols, rows, thickness: 1.2, cells, ...extra };
}

function label(extra?: Partial<LabelTabConfig>): LabelTabConfig {
  return {
    enabled: true,
    mode: 'socket',
    support: 'bracket',
    depth: 12,
    width: 100,
    alignment: 'center',
    ...extra,
  };
}

/** Deep enough that a back+front pair never collides in these fixtures. */
const INNER_D = 100;

function plates(
  compartments: CompartmentConfig,
  innerWmm: number,
  extra?: {
    label?: Partial<LabelTabConfig>;
    innerDmm?: number;
  }
): ReturnType<typeof planLabelPlates> {
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    compartments,
    label: label(extra?.label),
    cutouts: [],
  };
  return planLabelPlates({
    params,
    innerWmm,
    innerDmm: extra?.innerDmm ?? INNER_D,
    wallHeightMm: 40,
    clearanceMm: CLEARANCE,
  });
}

describe('planLabelSockets', () => {
  it('fits a 1U plate in a single-compartment 1U bin', () => {
    // 1U bin, default 1.2mm walls: innerW = 42 − 0.5 − 2.4 = 39.1mm.
    const plan = planLabelSockets(
      grid(1, 1, [0]),
      cutInterior(grid(1, 1, [0]), 39.1, 80),
      CLEARANCE
    );
    expect(plan.compartments).toHaveLength(1);
    expect(plan.compartments[0]).toMatchObject({
      compartmentId: 0,
      autoWidthU: 1,
      plateWidthU: 1,
    });
    expect(plan.spanningWidthU).toBeNull();
    expect(plan.anyFits).toBe(true);
  });

  it('quantizes each compartment to the largest fitting width', () => {
    // 3U-wide bin (~123.1mm inner), one full-width compartment → 3U plate
    // needs 122.3mm; 2U in a 2-col split (~60.9mm each) fits only 1U.
    const wide = planLabelSockets(
      grid(1, 1, [0]),
      cutInterior(grid(1, 1, [0]), 123.1, 80),
      CLEARANCE
    );
    expect(wide.compartments[0].plateWidthU).toBe(3);

    const halved = planLabelSockets(
      grid(2, 1, [0, 1]),
      cutInterior(grid(2, 1, [0, 1]), 123.1, 80),
      CLEARANCE
    );
    expect(halved.compartments.map((p) => p.plateWidthU)).toEqual([1, 1]);
  });

  it('deducts divider halves only at interior boundaries', () => {
    // 2 columns: each side loses thickness/2 = 0.6mm at the divider only.
    const plan = planLabelSockets(
      grid(2, 1, [0, 1]),
      cutInterior(grid(2, 1, [0, 1]), 80, 80),
      CLEARANCE
    );
    expect(plan.compartments[0].availableWidthMm).toBeCloseTo(39.4);
    expect(plan.compartments[1].availableWidthMm).toBeCloseTo(39.4);
  });

  it('spans merged columns as one compartment', () => {
    // 2×1 with both cells merged → one compartment spanning the full width
    // (a 2U socket needs 80.3mm: 78 + 0.3 clearance + 2×1 walls).
    const plan = planLabelSockets(
      grid(2, 1, [0, 0]),
      cutInterior(grid(2, 1, [0, 0]), 81, 80),
      CLEARANCE
    );
    expect(plan.compartments).toHaveLength(1);
    expect(plan.compartments[0].availableWidthMm).toBeCloseTo(81);
    expect(plan.compartments[0].plateWidthU).toBe(2);
  });

  it('honors a per-compartment override when it fits', () => {
    const plan = planLabelSockets(
      grid(1, 1, [0], { labelPlateWidths: [1] }),
      { innerW: 123.1, innerD: 80, cavities: null },
      CLEARANCE
    );
    expect(plan.compartments[0].autoWidthU).toBe(3);
    expect(plan.compartments[0].plateWidthU).toBe(1);
  });

  it('falls back to auto when the override no longer fits', () => {
    const plan = planLabelSockets(
      grid(1, 1, [0], { labelPlateWidths: [3] }),
      { innerW: 39.1, innerD: 80, cavities: null },
      CLEARANCE
    );
    expect(plan.compartments[0].plateWidthU).toBe(1);
  });

  it('falls back to one bin-spanning socket when no compartment fits', () => {
    // 4 columns across a 2U bin (~81.1mm inner): each column ~19.4mm — too
    // narrow for any plate — but the full interior hosts a 2U socket.
    const plan = planLabelSockets(
      grid(4, 1, [0, 1, 2, 3]),
      { innerW: 81.1, innerD: 80, cavities: null },
      CLEARANCE
    );
    expect(plan.compartments.every((p) => p.plateWidthU === null)).toBe(true);
    expect(plan.spanningWidthU).toBe(2);
    expect(plan.anyFits).toBe(true);
  });

  it('reports nothing fits for bins narrower than a 1U socket', () => {
    // Half-grid 0.5U bin: ~18.35mm inner — no standard plate fits anywhere.
    const plan = planLabelSockets(
      grid(1, 1, [0]),
      cutInterior(grid(1, 1, [0]), 18.35, 80),
      CLEARANCE
    );
    expect(plan.compartments[0].plateWidthU).toBeNull();
    expect(plan.spanningWidthU).toBeNull();
    expect(plan.anyFits).toBe(false);
  });

  it('grows clearance shrinks what fits', () => {
    expect(
      planLabelSockets(grid(1, 1, [0]), cutInterior(grid(1, 1, [0]), 39.1, 80), 2.6).anyFits
    ).toBe(true);
    expect(
      planLabelSockets(grid(1, 1, [0]), cutInterior(grid(1, 1, [0]), 39.1, 80), 2.8).anyFits
    ).toBe(false);
  });

  it('keeps a 2U plate in a 2U bin at every wall thickness', () => {
    for (const wallMm of [1.2, 1.6, 2, 2.4]) {
      const innerW = 2 * 42 - 0.5 - 2 * wallMm;
      const plan = planLabelSockets(
        grid(1, 1, [0]),
        cutInterior(grid(1, 1, [0]), innerW, 80),
        CLEARANCE
      );
      expect(plan.compartments[0].plateWidthU).toBe(2);
    }
  });

  it('lets divider-bounded compartments use the backed allowance', () => {
    const plan = planLabelSockets(
      grid(2, 1, [0, 1], { thickness: 2.4 }),
      { innerW: 4 * 42 - 0.5 - 2 * 2.4, innerD: 80, cavities: null },
      CLEARANCE
    );
    expect(plan.compartments[0].availableWidthMm).toBeCloseTo(80.15);
    expect(plan.compartments.map((p) => p.plateWidthU)).toEqual([2, 2]);
  });

  // Sizing against the nominal grid line handed the narrowed compartment a
  // plate too wide for the space its shifted divider actually leaves.
  it('sizes plates against the shifted divider, not the grid line', () => {
    const shifted = grid(2, 1, [0, 1], {
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -30, offsetEnd: -30 }],
    });

    const plan = planLabelSockets(shifted, cutInterior(shifted, 160, 80), CLEARANCE);

    expect(plan.compartments[0].availableWidthMm).toBeCloseTo(49.4, 5);
    expect(plan.compartments[1].availableWidthMm).toBeCloseTo(109.4, 5);
  });

  it('leaves an unshifted grid on its nominal boundaries', () => {
    const plan = planLabelSockets(
      grid(2, 1, [0, 1]),
      cutInterior(grid(2, 1, [0, 1]), 160, 80),
      CLEARANCE
    );

    expect(plan.compartments[0].availableWidthMm).toBeCloseTo(79.4, 5);
    expect(plan.compartments[1].availableWidthMm).toBeCloseTo(79.4, 5);
  });
});

describe('planLabelPlates', () => {
  it('emits one plate per socketed compartment carrying its text', () => {
    expect(plates(grid(2, 1, [0, 1], { compartmentTexts: ['SCREWS', '  BOLTS '] }), 123.1)).toEqual(
      [
        { scope: 'compartment', compartmentId: 0, anchor: 'back', widthU: 1, text: 'SCREWS' },
        { scope: 'compartment', compartmentId: 1, anchor: 'back', widthU: 1, text: 'BOLTS' },
      ]
    );
  });

  it('skips compartments whose tab hosts no socket', () => {
    // 4 columns on a 3U bin: outer columns (~29mm) fit nothing; a merged
    // middle pair (~60mm) fits 1U.
    expect(plates(grid(4, 1, [0, 1, 1, 2], { compartmentTexts: ['A', 'B', 'C'] }), 123.1)).toEqual([
      { scope: 'compartment', compartmentId: 1, anchor: 'back', widthU: 1, text: 'B' },
    ]);
  });

  it('carries valid per-compartment icons and drops unknown ids', () => {
    expect(
      plates(
        grid(2, 1, [0, 1], {
          compartmentTexts: ['A', 'B'],
          labelIcons: ['bolt', 'not-a-real-icon'],
        }),
        123.1
      )
    ).toEqual([
      {
        scope: 'compartment',
        compartmentId: 0,
        anchor: 'back',
        widthU: 1,
        text: 'A',
        icon: 'bolt',
      },
      { scope: 'compartment', compartmentId: 1, anchor: 'back', widthU: 1, text: 'B' },
    ]);
  });

  it('gives every row one full-width plate when no compartment fits one', () => {
    expect(
      plates(grid(4, 2, [0, 1, 2, 3, 4, 5, 6, 7], { compartmentTexts: ['A', 'B'] }), 81.1, {
        label: { rowTexts: ['Front', ' Back '] },
      })
    ).toEqual([
      { scope: 'row', row: 0, anchor: 'back', widthU: 2, text: 'Front', rowsForced: true },
      { scope: 'row', row: 1, anchor: 'back', widthU: 2, text: 'Back', rowsForced: true },
    ]);
  });

  it('emits no plates when nothing fits', () => {
    expect(plates(grid(1, 1, [0]), 18.35)).toEqual([]);
  });

  it('produces blank plates for compartments without text', () => {
    expect(plates(grid(1, 1, [0]), 39.1)).toEqual([
      { scope: 'compartment', compartmentId: 0, anchor: 'back', widthU: 1, text: '' },
    ]);
  });

  it('anchors the plate to the front wall for edges=front', () => {
    expect(
      plates(grid(1, 1, [0], { compartmentTexts: ['A'] }), 39.1, { label: { edges: 'front' } })
    ).toEqual([{ scope: 'compartment', compartmentId: 0, anchor: 'front', widthU: 1, text: 'A' }]);
  });

  // Each compartment hosts a socket per edge, so it needs a plate per
  // edge. Shipping one plate for two sockets left users a sheet half short.
  it('emits a plate per edge for edges=both', () => {
    expect(
      plates(grid(2, 1, [0, 1], { compartmentTexts: ['A', 'B'] }), 123.1, {
        label: { edges: 'both' },
      })
    ).toEqual([
      { scope: 'compartment', compartmentId: 0, anchor: 'back', widthU: 1, text: 'A' },
      { scope: 'compartment', compartmentId: 0, anchor: 'front', widthU: 1, text: 'A' },
      { scope: 'compartment', compartmentId: 1, anchor: 'back', widthU: 1, text: 'B' },
      { scope: 'compartment', compartmentId: 1, anchor: 'front', widthU: 1, text: 'B' },
    ]);
  });

  it('drops the front plate where the back+front pair would collide', () => {
    // 2·depth + 2·inset = 24mm against a 20mm compartment: the worker drops
    // the front tab, so no plate may ship for it.
    expect(
      plates(grid(1, 1, [0], { compartmentTexts: ['A'] }), 39.1, {
        label: { edges: 'both' },
        innerDmm: 20,
      })
    ).toEqual([{ scope: 'compartment', compartmentId: 0, anchor: 'back', widthU: 1, text: 'A' }]);
  });

  it('drops both plates when the tab body is deeper than the compartment', () => {
    expect(plates(grid(1, 1, [0]), 39.1, { label: { edges: 'both' }, innerDmm: 10 })).toEqual([]);
  });

  it('counts each edge separately for a full-width row plate', () => {
    expect(
      plates(grid(4, 1, [0, 1, 2, 3]), 81.1, {
        label: { edges: 'both', rowTexts: ['Hardware'] },
      })
    ).toEqual([
      { scope: 'row', row: 0, anchor: 'back', widthU: 2, text: 'Hardware', rowsForced: true },
      { scope: 'row', row: 0, anchor: 'front', widthU: 2, text: 'Hardware', rowsForced: true },
    ]);
  });

  it('drops the full-width front plate when the pair would collide', () => {
    expect(
      plates(grid(4, 1, [0, 1, 2, 3]), 81.1, {
        label: { edges: 'both' },
        innerDmm: 20,
      })
    ).toEqual([{ scope: 'row', row: 0, anchor: 'back', widthU: 2, text: '', rowsForced: true }]);
  });

  describe('full-width mode', () => {
    it('emits one bin-wide plate per row, captioned from rowTexts', () => {
      expect(
        plates(grid(2, 2, [0, 1, 2, 3], { compartmentTexts: ['A', 'B', 'C', 'D'] }), 123.1, {
          label: { span: true, rowTexts: ['FRONT ROW', ' BACK ROW '] },
        })
      ).toEqual([
        { scope: 'row', row: 0, anchor: 'back', widthU: 3, text: 'FRONT ROW' },
        { scope: 'row', row: 1, anchor: 'back', widthU: 3, text: 'BACK ROW' },
      ]);
    });

    it('emits a plate per edge for edges=both', () => {
      expect(
        plates(grid(2, 1, [0, 1]), 123.1, {
          label: { span: true, edges: 'both', rowTexts: ['ONLY'] },
        })
      ).toEqual([
        { scope: 'row', row: 0, anchor: 'back', widthU: 3, text: 'ONLY' },
        { scope: 'row', row: 0, anchor: 'front', widthU: 3, text: 'ONLY' },
      ]);
    });

    it('keeps a plate per row when no compartment fits one', () => {
      expect(
        plates(grid(4, 2, [0, 1, 2, 3, 4, 5, 6, 7]), 81.1, {
          label: { span: true, rowTexts: ['X', 'Y'] },
        })
      ).toEqual([
        { scope: 'row', row: 0, anchor: 'back', widthU: 2, text: 'X' },
        { scope: 'row', row: 1, anchor: 'back', widthU: 2, text: 'Y' },
      ]);
    });

    it('skips rows whose compartments merge across the boundary', () => {
      // Column 0 runs straight through row 0 into row 1, so row 0's back edge
      // has no full-width wall to hang a shelf from.
      expect(
        plates(grid(2, 2, [0, 1, 0, 2]), 123.1, { label: { span: true, rowTexts: ['X', 'Y'] } })
      ).toEqual([{ scope: 'row', row: 1, anchor: 'back', widthU: 3, text: 'Y' }]);
    });
  });
});

describe('planLabelSockets width percentage (#3402)', () => {
  const grid = { cols: 1, rows: 1, thickness: 1.2, cells: [0] };

  it('plans against the full span by default', () => {
    // A 3x1 bin's single compartment takes the widest standard plate.
    const plan = planLabelSockets(grid, cutInterior(grid, 123.1, 80), 0.3);
    expect(plan.compartments[0].autoWidthU).toBe(3);
  });

  it('steps the plate down as the tab narrows', () => {
    // The plate must follow the TAB: keeping the compartment's 3u here would
    // size a pocket for room the shelf no longer has.
    expect(
      planLabelSockets(grid, cutInterior(grid, 123.1, 80), 0.3, 70).compartments[0].autoWidthU
    ).toBe(2);
    expect(
      planLabelSockets(grid, cutInterior(grid, 123.1, 80), 0.3, 40).compartments[0].autoWidthU
    ).toBe(1);
  });

  it('reports the narrowed span, not the compartment span', () => {
    const full = planLabelSockets(grid, cutInterior(grid, 123.1, 80), 0.3).compartments[0]
      .availableWidthMm;
    const half = planLabelSockets(grid, cutInterior(grid, 123.1, 80), 0.3, 50).compartments[0]
      .availableWidthMm;
    expect(half).toBeCloseTo(full / 2, 5);
  });

  it('leaves no plate fitting once the tab is too narrow for even 1u', () => {
    const plan = planLabelSockets(grid, cutInterior(grid, 123.1, 80), 0.3, 10);
    expect(plan.compartments[0].plateWidthU).toBeNull();
  });

  it('keeps full end walls on a tab narrower than its compartment', () => {
    expect(
      planLabelSockets(grid, cutInterior(grid, 80, 80), 0.3, 99).compartments[0].autoWidthU
    ).toBe(1);
    expect(
      planLabelSockets(grid, cutInterior(grid, 79.2, 80), 0.3).compartments[0].autoWidthU
    ).toBe(2);
  });
});

describe('planLabelPlates for a shadow board', () => {
  const boardParams = (cutouts: BinParams['cutouts']): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 2,
    height: 4,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false },
    // Label tabs are unavailable on a solid bin, so a board reaching this
    // function always arrives with the tab feature off.
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: false },
    cutouts,
  });

  const boardCutout = (over: Partial<BinParams['cutouts'][number]> = {}) => ({
    id: 'c1',
    shape: 'rectangle' as const,
    x: 40,
    y: 8,
    width: 25,
    depth: 18,
    cutDepth: 8,
    rotation: 0,
    cornerRadius: 0,
    label: 'M4',
    groupId: null,
    labelMode: 'socket' as const,
    textAnchor: 'top' as const,
    ...over,
  });

  function boardPlates(cutouts: BinParams['cutouts']) {
    return planLabelPlates({
      params: boardParams(cutouts),
      innerWmm: 123.1,
      innerDmm: 81.1,
      wallHeightMm: 28,
      clearanceMm: CLEARANCE,
    });
  }

  // The gate lives inside this function precisely so a caller that checks
  // `label.enabled` first cannot leave a board's sockets without plates.
  it('plans a plate for a board whose label tabs are off', () => {
    const plates = boardPlates([boardCutout()]);

    expect(plates).toHaveLength(1);
    expect(plates[0]).toMatchObject({ scope: 'cutout', cutoutId: 'c1', text: 'M4' });
  });

  it('captions each plate from its own cutout', () => {
    const plates = boardPlates([
      boardCutout({ id: 'a', label: 'M3', x: 25, y: 8 }),
      boardCutout({ id: 'b', label: 'M5', x: 70, y: 8 }),
    ]);

    expect(plates.map((p) => p.text).sort()).toEqual(['M3', 'M5']);
  });

  it('carries an icon onto the plate', () => {
    const [plate] = boardPlates([boardCutout({ labelIcon: 'hexKey' })]);

    expect(plate.icon).toBe('hexKey');
  });

  it('plans nothing for a board whose cutouts are all engraved', () => {
    expect(boardPlates([boardCutout({ labelMode: 'engrave', engraveLabel: true })])).toEqual([]);
  });

  // `featuresStage` cuts cutouts only on the solid branch, so a hollow bin
  // carrying leftover cutouts (style switched away from solid) has no pockets.
  // Planning plates for it would offer parts with nothing to click into.
  it('plans nothing for a bin whose body is not solid', () => {
    const params = boardParams([boardCutout()]);
    const hollow: BinParams = {
      ...params,
      style: 'standard',
      base: { ...params.base, solid: false },
    };

    expect(
      planLabelPlates({
        params: hollow,
        innerWmm: 123.1,
        innerDmm: 81.1,
        wallHeightMm: 28,
        clearanceMm: CLEARANCE,
      })
    ).toEqual([]);
  });
});

describe('planLabelPlates wall slots', () => {
  const slots = (
    width: number,
    depth: number,
    sides = { front: true, back: false, left: false, right: false },
    everyCells = 1
  ): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width,
    depth,
    cutouts: [],
    wallLabelSlots: { enabled: true, sides, everyCells },
  });
  const plan = (params: BinParams, wallHeightMm = 40) =>
    planLabelPlates({
      params,
      innerWmm: 100,
      innerDmm: INNER_D,
      wallHeightMm,
      clearanceMm: CLEARANCE,
    });

  it('adds one blank 1u plate per slot, after the socket plates', () => {
    const entries = plan(slots(3, 2));
    expect(entries).toEqual([
      { scope: 'wall', side: 'front', widthU: 1, text: '' },
      { scope: 'wall', side: 'front', widthU: 1, text: '' },
      { scope: 'wall', side: 'front', widthU: 1, text: '' },
    ]);
  });

  it('keeps the socket plates and appends the wall plates', () => {
    const params: BinParams = {
      ...slots(2, 2, { front: false, back: false, left: true, right: false }, 2),
      compartments: grid(1, 1, [0], { compartmentTexts: ['Bits'] }),
      label: label(),
    };
    const entries = plan(params);
    expect(entries.map((e) => e.scope)).toEqual(['compartment', 'wall']);
    expect(entries[0].text).toBe('Bits');
  });

  it('plans none while the slots are off or refused', () => {
    expect(plan({ ...slots(3, 2), wallLabelSlots: undefined })).toEqual([]);
    expect(plan(slots(3, 2), 10)).toEqual([]);
  });

  it('adds the plates of a low front, with their captions', () => {
    const lowFront = { side: 'front', heightMm: 13, angleDeg: 45 } as const;
    const base = { ...slots(2, 3), wallLabelSlots: undefined, height: 6 };
    const wide = { ...lowFront, label: { plates: 'wide', text: 'Screws' } } as const;
    expect(plan({ ...base, lowFront: wide })).toEqual([
      { scope: 'lowFront', widthU: 2, text: 'Screws' },
    ]);
    const compartments = grid(2, 1, [0, 1], { compartmentTexts: ['M3', 'M4'] });
    const cells = { ...lowFront, label: { plates: 'cells' } } as const;
    expect(plan({ ...base, compartments, lowFront: cells }).map((e) => e.text)).toEqual([
      'M3',
      'M4',
    ]);
  });

  it('lifts the wall by the collar so a short bin with one still fits', () => {
    expect(plan({ ...slots(2, 2), extraWallHeightMm: 8 }, 8)).toHaveLength(2);
  });
});
