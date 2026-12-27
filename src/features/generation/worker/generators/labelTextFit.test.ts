/**
 * Runs against the real kernel and the real font: the whole point of the
 * overflow report is that it agrees with what `buildTextSolid` will decide, and
 * a stubbed text metric would agree with nothing.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import { loadFont } from 'brepjs';
import { isErr } from '@/core/result';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportLabelTextOverflow, planLabelTextOverflow } from './labelTextFit';
import { planTypeStem } from './typeStemGuard';
import type { BinParams } from '@/shared/types/bin';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
  const buffer = readFileSync(
    resolve(__dirname, '../../../../shared/fonts/assets/AtkinsonHyperlegible-Regular.ttf')
  );
  const result = await loadFont(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    'atkinson'
  );
  if (isErr(result)) throw new Error(`Font load failed: ${result.error.message}`);
}, 30_000);

/** A narrow 1x2 bin: each compartment tab is ~19mm wide, so a long caption
 *  cannot reach `minFontSize` (3mm) and the builder drops it. */
/**
 * Fixtures pin the NEUTRAL type style rather than inheriting the shipped
 * default. What is under test is the host math (does this caption fit this
 * tab, this plate, this band), and reading the design's current look would
 * re-tune every threshold here the next time that look changes.
 */
const params = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  textDefaults: DEFAULT_TEXT_STYLE_DEFAULTS,
  width: 1,
  depth: 2,
  compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1] },
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
  ...over,
});

describe('planLabelTextOverflow on a tab too short for the smallest size', () => {
  const tall = (depth: number): BinParams =>
    params({
      width: 2,
      depth: 2,
      height: 6,
      compartments: {
        cols: 2,
        rows: 1,
        thickness: 1.2,
        cells: [0, 1],
        compartmentTexts: ['M4', 'A'],
      },
      textDefaults: {
        ...DEFAULT_TEXT_STYLE_DEFAULTS,
        sizeMode: 'fixed',
        fixedSize: 9,
        minFontSize: 9,
      },
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth },
    });

  it('says the tab is too short, and names the depth that holds each caption', () => {
    const overflow = planLabelTextOverflow(tall(8));
    expect(overflow.map((o) => o.index)).toEqual([0, 1]);
    for (const o of overflow) {
      expect(o.tooShort).toBe(true);
      expect(o.fitsAtDepthMm).toBeGreaterThan(8);
    }
  });

  it('names a depth at which the caption then fits', () => {
    const depth = planLabelTextOverflow(tall(8))[0]?.fitsAtDepthMm ?? 0;
    expect(planLabelTextOverflow(tall(depth)).map((o) => o.index)).not.toContain(0);
    expect(planLabelTextOverflow(tall(depth - 1)).map((o) => o.index)).toContain(0);
  });

  it('prints every caption at the floor the stroke fix takes from the reported room', () => {
    const captions = (textDefaults: BinParams['textDefaults']) =>
      params({
        width: 2,
        depth: 2,
        height: 6,
        compartments: {
          cols: 2,
          rows: 1,
          thickness: 1.2,
          cells: [0, 1],
          compartmentTexts: ['M4 SCREWS', 'WASHERS'],
        },
        textDefaults,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 8 },
      });
    const before = captions(DEFAULT_TEXT_STYLE_DEFAULTS);
    expect(planLabelTextOverflow(before)).toEqual([]);
    const room = planTypeStem(before)?.minRoomMm ?? 0;
    expect(room).toBeGreaterThan(DEFAULT_TEXT_STYLE_DEFAULTS.minFontSize);
    const floor = Math.floor(room * 10) / 10;
    const after = captions({
      ...DEFAULT_TEXT_STYLE_DEFAULTS,
      sizeMode: 'fixed',
      fixedSize: 9,
      minFontSize: floor,
    });
    expect(planLabelTextOverflow(after)).toEqual([]);
  });

  it('never offers a depth that drops the tab of a shallower compartment', () => {
    // Compartment 0 is too shallow for the tab depth that compartment 1 needs.
    const unequal = (depth: number) =>
      planLabelTextOverflow(
        params({
          width: 2,
          depth,
          height: 6,
          compartments: {
            cols: 1,
            rows: 3,
            thickness: 1.2,
            cells: [0, 1, 1],
            compartmentTexts: ['', 'A'],
          },
          textDefaults: {
            ...DEFAULT_TEXT_STYLE_DEFAULTS,
            sizeMode: 'fixed',
            fixedSize: 9,
            minFontSize: 9,
          },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 8 },
        })
      );
    expect(unequal(1.5)).toEqual([
      { scope: 'compartment', index: 1, tooShort: true, fitsAtDepthMm: 14 },
    ]);
    expect(unequal(1)).toEqual([{ scope: 'compartment', index: 1, tooShort: true }]);
  });

  it('never offers a depth whose wider margin drops a caption that prints now', () => {
    // The margin grows with the tab until it reaches the style's, so a deeper
    // tab can leave a long word less width than it has now.
    const wide = (depth: number) =>
      planLabelTextOverflow(
        params({
          width: 2,
          depth: 2,
          height: 6,
          compartments: {
            cols: 2,
            rows: 1,
            thickness: 1.2,
            cells: [0, 1],
            compartmentTexts: ['AB\nCD', 'W'.repeat(14)],
          },
          textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, margin: 3 },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth },
        })
      );
    expect(wide(14).map((o) => o.index)).toEqual([1]);
    expect(wide(8)).toEqual([{ scope: 'compartment', index: 0, tooShort: true }]);
  });

  it('gives every short caption one depth at which all of them print', () => {
    const shorts = planLabelTextOverflow(
      params({
        width: 2,
        depth: 2,
        height: 6,
        compartments: {
          cols: 2,
          rows: 1,
          thickness: 1.2,
          cells: [0, 1],
          compartmentTexts: ['AB\nCD', 'A\nB\nC'],
        },
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 8 },
      })
    );
    const depths = new Set(shorts.map((o) => o.fitsAtDepthMm));
    expect(shorts).toHaveLength(2);
    expect(depths.size).toBe(1);
    const [depth] = [...depths];
    expect(depth).toBeDefined();
  });

  it('does not call a caption too short when only its width is the problem', () => {
    const [overflow] = planLabelTextOverflow(
      params({
        compartments: {
          cols: 2,
          rows: 1,
          thickness: 1.2,
          cells: [0, 1],
          compartmentTexts: ['M3', 'PHILLIPSPANHEADSTAINLESS114'],
        },
      })
    );
    expect(overflow?.tooShort).toBeUndefined();
    expect(overflow?.fitsAtDepthMm).toBeUndefined();
  });
});

describe('planLabelTextOverflow', () => {
  it('reports nothing when labels are disabled', () => {
    expect(
      planLabelTextOverflow(params({ label: { ...DEFAULT_BIN_PARAMS.label, enabled: false } }))
    ).toEqual([]);
  });

  it('reports nothing for a caption that fits', () => {
    expect(
      planLabelTextOverflow(
        params({
          compartments: {
            cols: 2,
            rows: 1,
            thickness: 1.2,
            cells: [0, 1],
            compartmentTexts: ['M3', ''],
          },
        })
      )
    ).toEqual([]);
  });

  it('reports the compartment whose caption cannot reach the legibility floor', () => {
    const overflow = planLabelTextOverflow(
      params({
        compartments: {
          cols: 2,
          rows: 1,
          thickness: 1.2,
          cells: [0, 1],
          compartmentTexts: ['M3', 'PHILLIPSPANHEADSTAINLESS114'],
        },
      })
    );
    expect(overflow).toEqual([{ scope: 'compartment', index: 1 }]);
  });

  it('measures a back-wall caption against the shelf the stacking lip leaves in view', () => {
    // 6.5 mm of shelf holds "M3" at the floor size; the 5.1 mm in view does not.
    const shallow = (stackingLip: boolean) =>
      planLabelTextOverflow(
        params({
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip },
          compartments: { cols: 1, rows: 1, thickness: 1.2, cells: [0], compartmentTexts: ['M3'] },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 6.5 },
        })
      );
    expect(shallow(false)).toEqual([]);
    expect(shallow(true)).toEqual([
      { scope: 'compartment', index: 0, tooShort: true, fitsAtDepthMm: 8 },
    ]);
  });

  it('reports a caption that fits the shelf on the divider but not the one under the lip', () => {
    // Row 0's back shelf hangs from the divider and the lip covers more of its front shelf.
    const twoRows = (edges: 'back' | 'front' | 'both') =>
      planLabelTextOverflow(
        params({
          depth: 3,
          compartments: {
            cols: 1,
            rows: 2,
            thickness: 1.2,
            cells: [0, 1],
            compartmentTexts: ['M3', ''],
          },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 7, edges },
        })
      );
    const underLip = [{ scope: 'compartment', index: 0, tooShort: true, fitsAtDepthMm: 8 }];
    expect(twoRows('back')).toEqual([]);
    expect(twoRows('front')).toEqual(underLip);
    expect(twoRows('both')).toEqual(underLip);
  });

  it('does not report a caption that wraps to fit, which used to print blank', () => {
    // The same caption with spaces in it: auto-wrap breaks it across lines
    // rather than dropping it, so there is nothing to report. Before wrapping
    // existed this printed an empty tab and the mesh held no evidence of it.
    const overflow = planLabelTextOverflow(
      params({
        compartments: {
          cols: 1,
          rows: 1,
          thickness: 1.2,
          cells: [0],
          compartmentTexts: ['PHILLIPS PAN HEAD 1-1/4 STAINLESS'],
        },
      })
    );
    expect(overflow).toEqual([]);
  });

  it('reports each overflowing compartment once under edges: both', () => {
    // 'both' plans the same compartment at two anchors with identical widths;
    // reporting per planned slot would double every entry.
    const overflow = planLabelTextOverflow(
      params({
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, edges: 'both' },
        compartments: {
          cols: 1,
          rows: 1,
          thickness: 1.2,
          cells: [0],
          compartmentTexts: ['PHILLIPSPANHEADSTAINLESS114'],
        },
      })
    );
    expect(overflow).toEqual([{ scope: 'compartment', index: 0 }]);
  });

  it('keys the report by ROW when the label spans the full width', () => {
    const overflow = planLabelTextOverflow(
      params({
        width: 1,
        depth: 2,
        compartments: { cols: 1, rows: 2, thickness: 1.2, cells: [0, 1] },
        label: {
          ...DEFAULT_BIN_PARAMS.label,
          enabled: true,
          span: true,
          rowTexts: ['', 'PHILLIPSPANHEADSTAINLESS114'],
        },
      })
    );
    expect(overflow).toEqual([{ scope: 'row', index: 1 }]);
  });

  it('measures the swappable caption against the plate band, icon included', () => {
    // An icon shares the plate's readable band, so it shrinks the text budget
    // by more than a third on a 1U plate. Asserting that CONTRAST — the same
    // caption fitting bare and overflowing beside an icon — proves the plate's
    // own host math is what's measured, without pinning a millimetre threshold
    // that a future margin tweak would invalidate.
    //
    // The caption is long enough that it WRAPS in both cases: what separates
    // them is that the icon leaves too little width for even three lines.
    const socketLabel = {
      ...DEFAULT_BIN_PARAMS.label,
      enabled: true,
      mode: 'socket' as const,
      depth: 14,
    };
    const base = {
      cols: 1,
      rows: 1,
      thickness: 1.2,
      cells: [0],
      compartmentTexts: ['M3 CAP SCREWS A2 STAINLESS HEX'],
    };

    const bare = planLabelTextOverflow(
      params({ width: 1, depth: 2, label: socketLabel, compartments: base })
    );
    const withIcon = planLabelTextOverflow(
      params({
        width: 1,
        depth: 2,
        label: socketLabel,
        compartments: { ...base, labelIcons: ['magnet'] },
      })
    );

    expect(bare).toEqual([]);
    expect(withIcon).toEqual([{ scope: 'compartment', index: 0 }]);
  });

  it('reports a swappable caption once when both edges seat a plate', () => {
    // `edges: 'both'` seats the same compartment's plate at each anchor and both
    // carry the same text, so the raw seat list would report it twice.
    const overflow = planLabelTextOverflow(
      params({
        width: 1,
        depth: 2,
        label: {
          ...DEFAULT_BIN_PARAMS.label,
          enabled: true,
          mode: 'socket',
          depth: 14,
          edges: 'both',
        },
        compartments: {
          cols: 1,
          rows: 1,
          thickness: 1.2,
          cells: [0],
          compartmentTexts: ['M3 CAP SCREWS A2 STAINLESS HEX SOCKET BUTTON HEAD FLANGED SERRATED'],
        },
      })
    );
    expect(overflow).toEqual([{ scope: 'compartment', index: 0 }]);
  });
});

describe('exportLabelTextOverflow', () => {
  it('reports nothing, and lets the export finish, when the report fails', () => {
    const broken = Object.defineProperty(params(), 'label', {
      get: () => {
        throw new Error('boom');
      },
    });
    expect(() => planLabelTextOverflow(broken)).toThrow('boom');
    expect(exportLabelTextOverflow(broken)).toEqual([]);
  });
});
