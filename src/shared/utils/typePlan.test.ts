import { describe, it, expect, beforeAll } from 'vitest';
import { planTypeBlock, planMinStemMm, type TypeMeasurer, type TypePlanOptions } from './typePlan';
import { DEFAULT_TEXT_STYLE_DEFAULTS, TEXT_PRESETS } from '@/shared/types/bin';
import type { TextStyleDefaults } from '@/shared/types/bin';
import { loadTestTypeMeasurer } from '@/test/testTypeMeasurer';

let measurer: TypeMeasurer;

beforeAll(() => {
  measurer = loadTestTypeMeasurer([
    'atkinson',
    'atkinson-bold',
    'jetbrains-mono',
    'barlow-condensed',
  ]);
});

const HOST = { width: 60, depth: 20 };

function plan(
  text: string,
  style: Partial<TextStyleDefaults>,
  extra: Partial<TypePlanOptions> = {}
) {
  return planTypeBlock(
    {
      text,
      style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, ...style },
      host: HOST,
      ...extra,
    },
    measurer
  );
}

describe('createTypeMeasurer', () => {
  it('reads the declared cap height rather than guessing from the ascender', () => {
    const vertical = measurer.vertical('atkinson');
    expect(vertical).not.toBeNull();
    // Atkinson Hyperlegible declares sCapHeight 668 at 1000 upem.
    expect(vertical?.capHeight).toBeCloseTo(0.668, 5);
  });

  it('distributes kerning across per-glyph advances so pen positions sum to the kerned width', () => {
    const run = measurer.run('HELLO', 'atkinson');
    expect(run).not.toBeNull();
    const summed = run?.advances.reduce((a, b) => a + b, 0) ?? 0;
    expect(summed).toBeCloseTo(run?.advance ?? -1, 6);
  });
});

describe('planTypeBlock fixed size on a short host', () => {
  // Two lines at the floor are too tall for this host, and one line fits.
  const tab = { width: 40, depth: 8 };
  const fixed = (minFontSize: number) =>
    planTypeBlock(
      {
        text: 'M4 SCREWS',
        style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize: 9, minFontSize },
        host: tab,
      },
      measurer
    );

  it('shrinks the one-line form when the wrapped form cannot reach the floor', () => {
    const result = fixed(3.5);
    expect(result).not.toBeNull();
    expect(result?.lines).toHaveLength(1);
    expect(result?.fontSize ?? 0).toBeGreaterThanOrEqual(3.5);
  });

  it('keeps the wrapped form when it fits larger than one line', () => {
    const result = planTypeBlock(
      {
        text: 'M4 SCREWS',
        style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize: 9, minFontSize: 2 },
        host: { width: 14, depth: 30 },
      },
      measurer
    );
    expect(result?.wrapped).toBe(true);
  });

  it('wraps again at a smaller size when the wanted size needs too many lines', () => {
    const at = (fixedSize: number, minFontSize: number) =>
      planTypeBlock(
        {
          text: 'PHILLIPS PAN HEAD SCREWS',
          style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize, minFontSize },
          host: { width: 30, depth: 20 },
        },
        measurer
      );
    expect(at(3, 3)?.wrapped).toBe(true);
    expect(at(9, 9)).toBeNull();
    const result = at(9, 3);
    expect(result?.wrapped).toBe(true);
    expect(result?.fontSize ?? 0).toBeGreaterThanOrEqual(3);
  });
});

describe('planTypeBlock fixed size that fits one line at the floor', () => {
  it('breaks the lines at a size above the one-line fit, where two lines fit larger', () => {
    const at = (fixedSize: number, minFontSize: number) =>
      planTypeBlock(
        {
          text: 'M3 M4 M5 M6',
          style: {
            ...DEFAULT_TEXT_STYLE_DEFAULTS,
            font: 'jetbrains-mono',
            sizeMode: 'fixed',
            fixedSize,
            minFontSize,
          },
          host: { width: 24, depth: 20 },
        },
        measurer
      );
    const oneLine = at(3, 3);
    expect(oneLine?.wrapped).toBe(false);
    const twoLines = at(6, 6);
    expect(twoLines?.lines).toHaveLength(2);
    const result = at(9, 3);
    expect(result?.fontSize ?? 0).toBeGreaterThanOrEqual(6);
  });

  const onShortHost = (fixedSize: number) =>
    planTypeBlock(
      {
        text: 'M3 M4 M5 M6',
        style: {
          ...DEFAULT_TEXT_STYLE_DEFAULTS,
          font: 'jetbrains-mono',
          sizeMode: 'fixed',
          fixedSize,
          minFontSize: 3,
        },
        host: { width: 24, depth: 14 },
      },
      measurer
    );

  it('finds the two-line fit under a request far past it', () => {
    const twoLines = onShortHost(5);
    expect(twoLines?.lines).toHaveLength(2);
    expect(twoLines?.fontSize).toBe(5);
    const result = onShortHost(40);
    expect(result?.lines).toHaveLength(2);
    expect(result?.fontSize ?? 0).toBeGreaterThanOrEqual(5);
  });

  it('never prints smaller for a larger request', () => {
    const sizes = [3, 4, 5, 6, 8, 12, 20, 40].map((size) => onShortHost(size)?.fontSize ?? 0);
    // The size search stops within 0.01 mm, so two shrunk sizes can differ by that much.
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1] - 0.01);
    }
    expect(sizes[sizes.length - 1]).toBeGreaterThan(5.3);
  });
});

describe('planTypeBlock anchoring', () => {
  it('flushes the INK to the margin on a bottom-left anchor, not the advance box', () => {
    const result = plan('HEX', {
      anchor: 'bottom-left',
      margin: 3,
      sizeMode: 'fixed',
      fixedSize: 6,
    });
    expect(result).not.toBeNull();
    const line = result?.lines[0];
    // H is neither round nor pointed, so no optical allowance applies and the
    // ink lands exactly on the margin.
    expect(line?.inkMinX).toBeCloseTo(-HOST.width / 2 + 3, 5);
  });

  it('lets a round leading glyph overhang the margin slightly', () => {
    const straight = plan('HEX', {
      anchor: 'bottom-left',
      margin: 3,
      sizeMode: 'fixed',
      fixedSize: 6,
    });
    const round = plan('OHM', {
      anchor: 'bottom-left',
      margin: 3,
      sizeMode: 'fixed',
      fixedSize: 6,
    });
    expect(round?.lines[0].inkMinX).toBeLessThan(straight?.lines[0].inkMinX ?? 0);
  });

  it('centres on the ink box so an asymmetric string is not visually off-centre', () => {
    const result = plan('J17.', { anchor: 'center', sizeMode: 'fixed', fixedSize: 6 });
    expect(result).not.toBeNull();
    const line = result?.lines[0];
    expect((line?.inkMinX ?? 0) + (line?.inkMaxX ?? 0)).toBeCloseTo(0, 5);
  });

  it('shares one baseline between a caps run and a descender run at the same size', () => {
    const caps = plan('HELLO', { anchor: 'bottom-left', sizeMode: 'fixed', fixedSize: 6 });
    const desc = plan('happy', { anchor: 'bottom-left', sizeMode: 'fixed', fixedSize: 6 });
    expect(caps?.lines[0].baselineY).toBeCloseTo(desc?.lines[0].baselineY ?? -1, 6);
  });

  it('applies the offset nudge on top of the anchored position', () => {
    const base = plan('HEX', { anchor: 'bottom-left', sizeMode: 'fixed', fixedSize: 6 });
    const moved = plan('HEX', {
      anchor: 'bottom-left',
      sizeMode: 'fixed',
      fixedSize: 6,
      offset: { x: 2, y: 1.5 },
    });
    expect((moved?.lines[0].inkMinX ?? 0) - (base?.lines[0].inkMinX ?? 0)).toBeCloseTo(2, 6);
    expect((moved?.lines[0].baselineY ?? 0) - (base?.lines[0].baselineY ?? 0)).toBeCloseTo(1.5, 6);
  });
});

describe('planTypeBlock vertical centring', () => {
  const CAP_HEIGHT = 0.668;
  const capMiddle = (result: ReturnType<typeof plan>): number => {
    const lines = result?.lines ?? [];
    const first = lines[0];
    const last = lines[lines.length - 1];
    return (first.baselineY + CAP_HEIGHT * first.fontSize + last.baselineY) / 2;
  };
  const fixed = { sizeMode: 'fixed', fixedSize: 9.6 } as const;

  it.each(['center', 'left', 'right'] as const)(
    'puts the middle of the capitals on the middle of the host for %s',
    (anchor) => {
      expect(Math.abs(capMiddle(plan('M3', { ...fixed, anchor })))).toBeLessThan(0.01);
    }
  );

  it('centres two lines from the first cap line to the last baseline', () => {
    const result = plan('M3 HEX\nhappy', { sizeMode: 'fixed', fixedSize: 5, lineScale: 0.7 });
    expect(result?.lines).toHaveLength(2);
    expect(Math.abs(capMiddle(result))).toBeLessThan(0.01);
  });

  it('gives captions with other letters one baseline', () => {
    const baselines = ['M3', '14', 'happy', 'Él'].map(
      (text) => plan(text, { ...fixed, fixedSize: 8 })?.lines[0].baselineY ?? NaN
    );
    for (const baseline of baselines) expect(baseline).toBeCloseTo(baselines[0], 6);
  });

  it('moves hanging letters back inside a host that they fill, and no further', () => {
    const host = { width: 60, depth: 10 };
    const result = plan('jg', { margin: 0, sizeMode: 'auto', maxFontSize: 40 }, { host });
    expect(result?.minY).toBeCloseTo(-host.depth / 2, 6);
    expect(result?.maxY ?? Infinity).toBeLessThanOrEqual(host.depth / 2 + 1e-6);
  });

  it('keeps the room for hanging letters in the middle when the host asks for the fitted block', () => {
    const host = { width: 60, depth: 10 };
    const style = { margin: 0, sizeMode: 'auto', maxFontSize: 40 } as const;
    const caps = plan('HEX', style, { host, centreOn: 'fitted-block' });
    const hanging = plan('HEXg', style, { host, centreOn: 'fitted-block' });
    expect(caps?.maxY).toBeCloseTo(host.depth / 2, 1);
    expect(hanging?.lines[0].baselineY).toBeCloseTo(caps?.lines[0].baselineY ?? NaN, 6);
  });

  it('moves a tall accent back inside a host that it fills', () => {
    const host = { width: 60, depth: 10 };
    const result = plan('É', { margin: 0, sizeMode: 'auto', maxFontSize: 40 }, { host });
    expect(result?.maxY ?? Infinity).toBeLessThanOrEqual(host.depth / 2 + 1e-6);
    expect(result?.minY ?? -Infinity).toBeGreaterThanOrEqual(-host.depth / 2 - 1e-6);
  });
});

describe('planTypeBlock type controls', () => {
  it('widens the advance by tracking on every gap but not after the last glyph', () => {
    const flat = plan('HEXNUT', { sizeMode: 'fixed', fixedSize: 6, tracking: 0 });
    const tracked = plan('HEXNUT', { sizeMode: 'fixed', fixedSize: 6, tracking: 0.1 });
    const gaps = 5;
    expect((tracked?.lines[0].advance ?? 0) - (flat?.lines[0].advance ?? 0)).toBeCloseTo(
      0.1 * 6 * gaps,
      5
    );
  });

  it('upper-cases at render time without touching the stored string', () => {
    const result = plan('m3 hex', { textCase: 'upper', sizeMode: 'fixed', fixedSize: 6 });
    expect(result?.lines[0].text).toBe('M3 HEX');
  });

  it('leaves an all-caps word alone under title case', () => {
    const result = plan('din 934 bolt', { textCase: 'title', sizeMode: 'fixed', fixedSize: 5 });
    expect(result?.lines[0].text).toBe('Din 934 Bolt');
  });

  it('renders an authored second line smaller when lineScale is set', () => {
    const result = plan('M3 HEX NUTS\nDIN 934', {
      sizeMode: 'fixed',
      fixedSize: 6,
      lineScale: 0.6,
    });
    expect(result?.lines).toHaveLength(2);
    expect(result?.lines[0].fontSize).toBeCloseTo(6, 6);
    expect(result?.lines[1].fontSize).toBeCloseTo(3.6, 6);
    expect(result?.lines[1].baselineY).toBeLessThan(result?.lines[0].baselineY ?? 0);
  });

  it('keeps a wrapped line at the primary size, since it is the same phrase', () => {
    const narrow = planTypeBlock(
      {
        text: 'STAINLESS WASHERS ASSORTED',
        style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize: 6, lineScale: 0.5 },
        host: { width: 40, depth: 24 },
      },
      measurer
    );
    expect(narrow?.wrapped).toBe(true);
    expect(narrow?.lines.length).toBeGreaterThan(1);
    for (const line of narrow?.lines ?? []) expect(line.fontSize).toBeCloseTo(6, 6);
  });
});

describe('planTypeBlock sizing', () => {
  it('honours a fixed size that fits rather than only shrinking below auto-fit', () => {
    const result = plan('M3', { sizeMode: 'fixed', fixedSize: 8 });
    expect(result?.fontSize).toBeCloseTo(8, 6);
    expect(result?.shrunk).toBe(false);
  });

  it('wraps before shrinking, and reports shrinking when wrapping is not enough', () => {
    const wrapped = planTypeBlock(
      {
        text: 'LONG CAPTION HERE',
        style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize: 8 },
        // Wide enough that wrapping is the binding fix and tall enough that
        // three lines plus the datum floor genuinely fit, so the assertion is
        // about the cascade rather than about a knife-edge host.
        host: { width: 44, depth: 30 },
      },
      measurer
    );
    expect(wrapped?.wrapped).toBe(true);
    expect(wrapped?.shrunk).toBe(false);
    expect(wrapped?.fontSize).toBeCloseTo(8, 6);

    const shrunk = planTypeBlock(
      {
        text: 'UNBREAKABLE',
        style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed', fixedSize: 12 },
        host: { width: 40, depth: 14 },
      },
      measurer
    );
    expect(shrunk?.shrunk).toBe(true);
    expect(shrunk?.fontSize).toBeLessThan(12);
  });

  it('snaps an auto-fitted size down onto the type scale, never up', () => {
    const free = plan('M3 HEX', { sizeMode: 'auto', maxFontSize: 40 });
    const snapped = plan('M3 HEX', { sizeMode: 'auto', maxFontSize: 40, snapToScale: true });
    expect(snapped?.fontSize).toBeLessThanOrEqual(free?.fontSize ?? 0);
    expect([2.5, 3, 3.5, 4, 5, 6, 8, 10, 12, 16, 20, 26, 32]).toContain(snapped?.fontSize);
  });

  it('lets a shared group size win over the style, still subject to the fit', () => {
    const result = plan('M3', { sizeMode: 'fixed', fixedSize: 12 }, { sharedSizeMm: 5 });
    expect(result?.fontSize).toBeCloseTo(5, 6);
  });

  it('keeps an anchored block inside the host it was fitted to', () => {
    // The bug the specimen sheet caught: the fit budgeted `capTop - inkBottom`
    // while the bottom anchor additionally reserved the font descender, so a
    // caption with no descenders was lifted clean out of the top of its host.
    // Asserted across every anchor and both caption shapes, because the two
    // that overflow are exactly the ones nobody thinks to check.
    for (const anchor of [
      'top-left',
      'top',
      'top-right',
      'left',
      'center',
      'right',
      'bottom-left',
      'bottom',
      'bottom-right',
    ] as const) {
      for (const text of ['M3', 'happy jg']) {
        const host = { width: 64, depth: 20 };
        const result = planTypeBlock(
          {
            text,
            style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, anchor, margin: 3, maxFontSize: 40 },
            host,
          },
          measurer
        );
        expect(result, `${anchor} / ${text}`).not.toBeNull();
        if (!result) continue;
        expect(result.maxY, `${anchor} / ${text} top`).toBeLessThanOrEqual(host.depth / 2 + 1e-6);
        expect(result.minY, `${anchor} / ${text} bottom`).toBeGreaterThanOrEqual(
          -host.depth / 2 - 1e-6
        );
        expect(result.maxX, `${anchor} / ${text} right`).toBeLessThanOrEqual(host.width / 2 + 1e-6);
        expect(result.minX, `${anchor} / ${text} left`).toBeGreaterThanOrEqual(
          -host.width / 2 - 1e-6
        );
      }
    }
  });

  it('returns null rather than a degenerate plan when the floor will not fit', () => {
    const result = planTypeBlock(
      {
        text: 'WAY TOO LONG FOR THIS HOST',
        style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, minFontSize: 6 },
        host: { width: 8, depth: 4 },
      },
      measurer
    );
    expect(result).toBeNull();
  });
});

describe('stem width', () => {
  it('measures a narrower stem for smaller type', () => {
    const big = plan('HEX', { sizeMode: 'fixed', fixedSize: 12 });
    const small = plan('HEX', { sizeMode: 'fixed', fixedSize: 3 });
    const bigStem = big ? planMinStemMm(big, measurer) : null;
    const smallStem = small ? planMinStemMm(small, measurer) : null;
    expect(bigStem).not.toBeNull();
    expect(smallStem).not.toBeNull();
    expect(smallStem ?? 0).toBeLessThan(bigStem ?? 0);
    expect((bigStem ?? 0) / (smallStem ?? 1)).toBeCloseTo(4, 1);
  });

  it('reports the bold cut as the wider stem at the same size, which is what makes it the fix', () => {
    const regular = plan('HEX', { font: 'atkinson', sizeMode: 'fixed', fixedSize: 6 });
    const bold = plan('HEX', { font: 'atkinson-bold', sizeMode: 'fixed', fixedSize: 6 });
    expect(regular).not.toBeNull();
    expect(bold).not.toBeNull();
    const regularStem = regular ? planMinStemMm(regular, measurer) : null;
    const boldStem = bold ? planMinStemMm(bold, measurer) : null;
    expect(boldStem ?? 0).toBeGreaterThan(regularStem ?? 0);
  });

  it('reads a condensed face as narrower at the same size, which is why it fits more', () => {
    const normal = plan('HEXNUTS', { font: 'atkinson', sizeMode: 'fixed', fixedSize: 6 });
    const condensed = plan('HEXNUTS', {
      font: 'barlow-condensed',
      sizeMode: 'fixed',
      fixedSize: 6,
    });
    expect(condensed?.lines[0].advance ?? Infinity).toBeLessThan(normal?.lines[0].advance ?? 0);
  });
});

describe('the engineering preset', () => {
  it('anchors bottom-left at a fixed size with open tracking and upper case', () => {
    const result = planTypeBlock(
      { text: 'm3 hex nuts', style: TEXT_PRESETS.engineering, host: HOST },
      measurer
    );
    expect(result?.lines[0].text).toBe('M3 HEX NUTS');
    expect(result?.fontSize).toBeCloseTo(6, 6);
    expect(result?.lines[0].trackingMm).toBeGreaterThan(0);
    expect(result?.lines[0].baselineY).toBeLessThan(0);
  });
});
