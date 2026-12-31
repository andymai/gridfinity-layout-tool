import { describe, it, expect } from 'vitest';
import { FeatureTag } from '@/shared/types/generation';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FEATURE_COLOR_CONFIG,
} from '@/features/bin-designer/constants/defaults';
import {
  LIP_CELL_ZONES,
  ZONE_ORDER,
  activeCornerColumns,
  activeLipCells,
  computeActiveZones,
  featureTagToColorZone,
  getZoneColor,
  isSingleColor,
  lipCellZone,
  lipCellsUniform,
  makeUniformLipCells,
  accentCutPlanes,
  bottomAccentCutZ,
  normalizePaletteLip,
  parseLipCell,
  resolveColorMapping,
  topAccentCutZ,
  withAccentZones,
  zoneIndex,
} from './featureColors';
import type { ActiveZonesParams, FeatureColorConfig, LipColorConfig } from './featureColors';
import type { BinParams } from './binParams';

const SINGLE = '#d4d8dc';

function lip(
  cells: Record<string, string> = {},
  corners: 1 | 2 | 4 = 1,
  bands: 1 | 2 | 4 = 1
): LipColorConfig {
  return { corners, bands, cells: { ...makeUniformLipCells(SINGLE), ...cells } };
}

function colors(overrides: Partial<FeatureColorConfig> = {}): FeatureColorConfig {
  return {
    enabled: false,
    body: SINGLE,
    lip: lip(),
    labelTab: SINGLE,
    base: SINGLE,
    scoop: SINGLE,
    dividers: SINGLE,
    text: SINGLE,
    lid: SINGLE,
    topAccent: { enabled: false, heightMm: 2, color: SINGLE },
    ...overrides,
  };
}

describe('featureTagToColorZone', () => {
  it('returns null for LIP (caller must resolve per-cell)', () => {
    expect(featureTagToColorZone(FeatureTag.LIP)).toBeNull();
  });

  it('maps tagged faces to their zones', () => {
    expect(featureTagToColorZone(FeatureTag.LABEL_TAB)).toBe('labelTab');
    expect(featureTagToColorZone(FeatureTag.SOCKET)).toBe('base');
    expect(featureTagToColorZone(FeatureTag.SCOOP)).toBe('scoop');
    expect(featureTagToColorZone(FeatureTag.DIVIDER)).toBe('dividers');
    expect(featureTagToColorZone(FeatureTag.TEXT)).toBe('text');
  });

  it.each([
    ['BASE', FeatureTag.BASE],
    ['UNKNOWN', FeatureTag.UNKNOWN],
  ] as const)('maps %s to body zone', (_name, tag) => {
    expect(featureTagToColorZone(tag)).toBe('body');
  });

  it('sends the label support to the body unless it follows the label', () => {
    expect(featureTagToColorZone(FeatureTag.LABEL_SUPPORT)).toBe('body');
    expect(featureTagToColorZone(FeatureTag.LABEL_SUPPORT, true)).toBe('labelTab');
  });
});

describe('lip cell helpers', () => {
  it('lipCellZone composes the id', () => {
    expect(lipCellZone('frontLeft', 0)).toBe('lip:frontLeft:0');
    expect(lipCellZone('backRight', 3)).toBe('lip:backRight:3');
  });

  it('parseLipCell round-trips valid ids and rejects others', () => {
    expect(parseLipCell('lip:frontRight:2')).toEqual({ corner: 'frontRight', band: 2 });
    expect(parseLipCell('body')).toBeNull();
    expect(parseLipCell('lip:frontRight:9')).toBeNull();
    expect(parseLipCell('lip:nope:0')).toBeNull();
  });

  it('makeUniformLipCells fills all 16 cells', () => {
    const cells = makeUniformLipCells('#abcdef');
    expect(Object.keys(cells)).toHaveLength(16);
    expect(LIP_CELL_ZONES.every((id) => cells[id] === '#abcdef')).toBe(true);
  });
});

describe('ZONE_ORDER', () => {
  it('contains all 16 lip cells with stable indices and body at 0', () => {
    expect(zoneIndex('body')).toBe(0);
    expect(new Set(ZONE_ORDER).size).toBe(ZONE_ORDER.length);
    for (const id of LIP_CELL_ZONES) expect(ZONE_ORDER).toContain(id);
  });
});

describe('getZoneColor', () => {
  it('returns the matching hex for each non-lip zone', () => {
    const c = colors({
      body: '#111',
      labelTab: '#222',
      base: '#333',
      scoop: '#444',
      dividers: '#555',
    });
    expect(getZoneColor(c, 'body')).toBe('#111');
    expect(getZoneColor(c, 'labelTab')).toBe('#222');
    expect(getZoneColor(c, 'base')).toBe('#333');
    expect(getZoneColor(c, 'scoop')).toBe('#444');
    expect(getZoneColor(c, 'dividers')).toBe('#555');
  });

  it('returns the cell color for a lip cell, falling back to body', () => {
    const c = colors({ lip: lip({ 'lip:frontLeft:0': '#fl', 'lip:backRight:2': '#br' }) });
    expect(getZoneColor(c, 'lip:frontLeft:0')).toBe('#fl');
    expect(getZoneColor(c, 'lip:backRight:2')).toBe('#br');
  });
});

describe('activeCornerColumns', () => {
  it('returns the active corner columns left→right', () => {
    expect(activeCornerColumns(1)).toEqual(['frontLeft']);
    expect(activeCornerColumns(2)).toEqual(['frontLeft', 'backLeft']);
    expect(activeCornerColumns(4)).toHaveLength(4);
  });
});

describe('activeLipCells', () => {
  it('returns corners × bands canonical cells', () => {
    expect(activeLipCells({ corners: 1, bands: 1 })).toEqual(['lip:frontLeft:0']);
    expect(activeLipCells({ corners: 2, bands: 1 })).toEqual(['lip:frontLeft:0', 'lip:backLeft:0']);
    expect(activeLipCells({ corners: 1, bands: 2 })).toEqual([
      'lip:frontLeft:0',
      'lip:frontLeft:1',
    ]);
    expect(activeLipCells({ corners: 4, bands: 4 })).toHaveLength(16);
  });
});

describe('lipCellsUniform', () => {
  it('is true for 1×1 and for a multi-cell grid whose active cells match', () => {
    expect(lipCellsUniform(lip())).toBe(true);
    expect(lipCellsUniform(lip(makeUniformLipCells('#112233'), 2, 2))).toBe(true);
  });

  it('is false when an active cell differs, and ignores inactive cells', () => {
    expect(lipCellsUniform(lip({ 'lip:backLeft:0': '#ff0000' }, 2, 1))).toBe(false);
    // The differing cell is inactive at 1×1, so the grid still reads uniform.
    expect(lipCellsUniform(lip({ 'lip:backRight:3': '#ff0000' }, 1, 1))).toBe(true);
  });
});

describe('isSingleColor', () => {
  it('returns true when all zones equal body', () => {
    expect(isSingleColor(colors(), ZONE_ORDER)).toBe(true);
  });

  it('returns false when any lip cell differs', () => {
    const c = colors({ lip: lip({ 'lip:frontLeft:0': '#ff0000' }) });
    expect(isSingleColor(c, ZONE_ORDER)).toBe(false);
  });

  it('treats mixed-case hex as the same color', () => {
    const c = colors({ body: '#FFF', labelTab: '#fff', text: '#FFF' });
    expect(isSingleColor(c, ['body', 'labelTab', 'text'])).toBe(true);
  });

  it("respects activeZones — a differing cell that isn't active doesn't count", () => {
    const c = colors({ lip: lip({ 'lip:frontLeft:0': '#ff0000' }) });
    // Lip not active → single color from the slicer's perspective.
    expect(isSingleColor(c, new Set(['body', 'base']))).toBe(true);
  });
});

describe('resolveColorMapping', () => {
  it('puts body at index 0 and dedupes equal colors', () => {
    const c: FeatureColorConfig = {
      enabled: false,
      body: '#aaaaaa',
      lip: { corners: 1, bands: 1, cells: makeUniformLipCells('#aaaaaa') },
      labelTab: '#aaaaaa',
      base: '#bbbbbb',
      scoop: '#aaaaaa',
      dividers: '#aaaaaa',
      text: '#aaaaaa',
      lid: '#aaaaaa',
      topAccent: { enabled: false, heightMm: 2, color: '#aaaaaa' },
    };
    const { colors: palette, colorToIndex, defaultIndex } = resolveColorMapping(c);
    expect(defaultIndex).toBe(0);
    expect(palette).toEqual(['#aaaaaa', '#bbbbbb']);
    expect(colorToIndex.get('#aaaaaa')).toBe(0);
    expect(colorToIndex.get('#bbbbbb')).toBe(1);
  });

  it('emits distinct slots when lip cells differ', () => {
    const c = colors({
      lip: lip({
        'lip:frontLeft:0': '#111111',
        'lip:frontRight:0': '#222222',
        'lip:backRight:0': '#333333',
        'lip:backLeft:0': '#444444',
      }),
    });
    const { colors: palette } = resolveColorMapping(c);
    expect(palette).toEqual(expect.arrayContaining(['#111111', '#222222', '#333333', '#444444']));
  });
});

describe('normalizePaletteLip', () => {
  it('coerces a legacy 4-corner palette to a uniform 1×1 grid', () => {
    const result = normalizePaletteLip(
      { frontLeft: '#ff0000', frontRight: '#ff0000', backRight: '#ff0000', backLeft: '#ff0000' },
      '#000000'
    );
    expect(result.corners).toBe(1);
    expect(result.bands).toBe(1);
    expect(result.cells['lip:frontLeft:0']).toBe('#ff0000');
  });

  it('passes through a grid palette and clamps counts', () => {
    const result = normalizePaletteLip(
      { corners: 4, bands: 2, cells: { 'lip:backRight:1': '#abcdef' } },
      '#000000'
    );
    expect(result.corners).toBe(4);
    expect(result.bands).toBe(2);
    expect(result.cells['lip:backRight:1']).toBe('#abcdef');
    expect(result.cells['lip:frontLeft:0']).toBe('#000000');
  });
});

describe('computeActiveZones', () => {
  const baseParams: ActiveZonesParams = {
    base: { style: 'standard', stackingLip: false },
    label: { enabled: false },
    scoop: { enabled: false },
    lid: { enabled: false },
    compartments: { cells: [0] },
  };

  it('omits lid when stacking lip is off', () => {
    expect(computeActiveZones({ ...baseParams, lid: { enabled: true } }).has('lid')).toBe(false);
  });

  it('adds lid when toggle is on AND stacking lip is present', () => {
    const zones = computeActiveZones({
      ...baseParams,
      lid: { enabled: true },
      base: { style: 'standard', stackingLip: true },
    });
    expect(zones.has('lid')).toBe(true);
  });

  it('adds exactly corners × bands lip cells when stacking lip is on', () => {
    const zones = computeActiveZones({
      ...baseParams,
      base: { style: 'standard', stackingLip: true },
      featureColors: { lip: { corners: 2, bands: 2 } },
    });
    const lipCells = [...zones].filter((z) => z.startsWith('lip:'));
    expect(lipCells).toHaveLength(4);
    expect(zones.has('lip:frontLeft:0')).toBe(true);
    expect(zones.has('lip:backLeft:1')).toBe(true);
  });

  it('defaults to a single lip cell when no grid is supplied', () => {
    const zones = computeActiveZones({
      ...baseParams,
      base: { style: 'standard', stackingLip: true },
    });
    const lipCells = [...zones].filter((z) => z.startsWith('lip:'));
    expect(lipCells).toEqual(['lip:frontLeft:0']);
  });

  it('adds topAccent when enabled with positive height, independent of the lip', () => {
    const zones = computeActiveZones({
      ...baseParams,
      base: { style: 'flat', stackingLip: false },
      featureColors: { lip: { corners: 1, bands: 1 }, topAccent: { enabled: true, heightMm: 2 } },
    });
    expect(zones.has('topAccent')).toBe(true);
  });

  it('adds bottomAccent on the same terms, and omits it when absent', () => {
    const params = (bottomAccent?: { enabled: boolean; heightMm: number }) =>
      computeActiveZones({
        ...baseParams,
        featureColors: { lip: { corners: 1, bands: 1 }, bottomAccent },
      });
    expect(params({ enabled: true, heightMm: 3 }).has('bottomAccent')).toBe(true);
    expect(params({ enabled: false, heightMm: 3 }).has('bottomAccent')).toBe(false);
    expect(params({ enabled: true, heightMm: 0 }).has('bottomAccent')).toBe(false);
    expect(params(undefined).has('bottomAccent')).toBe(false);
  });

  it('omits topAccent when disabled or zero height', () => {
    const disabled = computeActiveZones({
      ...baseParams,
      featureColors: { lip: { corners: 1, bands: 1 }, topAccent: { enabled: false, heightMm: 2 } },
    });
    expect(disabled.has('topAccent')).toBe(false);
    const zeroHeight = computeActiveZones({
      ...baseParams,
      featureColors: { lip: { corners: 1, bands: 1 }, topAccent: { enabled: true, heightMm: 0 } },
    });
    expect(zeroHeight.has('topAccent')).toBe(false);
  });

  describe('wall surface text (#2695)', () => {
    it('activates the text zone for a non-empty wall string', () => {
      const zones = computeActiveZones({
        ...baseParams,
        surfaceText: { walls: { front: 'Cables' } },
      });
      expect(zones.has('text')).toBe(true);
    });

    it('ignores blank wall strings', () => {
      const zones = computeActiveZones({
        ...baseParams,
        surfaceText: { walls: { front: '   ' } },
      });
      expect(zones.has('text')).toBe(false);
    });

    it('mirrors the worker gates: polygon bins skip wall text, solid bins keep it', () => {
      const polygon = computeActiveZones({
        ...baseParams,
        surfaceText: { walls: { front: 'Cables' } },
        cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
      });
      expect(polygon.has('text')).toBe(false);

      const solidBin = { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, solid: true } };
      const solid = computeActiveZones({
        ...solidBin,
        surfaceText: { walls: { front: 'Cables' } },
      });
      expect(solid.has('text')).toBe(true);
    });
  });

  describe('floor text', () => {
    const floorZones = (over: Partial<BinParams>): ReadonlySet<string> =>
      computeActiveZones({
        ...DEFAULT_BIN_PARAMS,
        ...over,
        surfaceText: { floorText: 'Screws' },
      });

    it('activates the text zone on a bin with a closed floor', () => {
      expect(floorZones({}).has('text')).toBe(true);
    });

    it.each<[string, Partial<BinParams>]>([
      ['solid', { style: 'solid', base: { ...DEFAULT_BIN_PARAMS.base, solid: true } }],
      ['slotted', { style: 'slotted' }],
      ['spacer', { base: { ...DEFAULT_BIN_PARAMS.base, spacer: true } }],
      ['lightweight', { base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true } }],
      [
        'half-lattice detachable',
        {
          width: 1,
          depth: 2,
          base: {
            ...DEFAULT_BIN_PARAMS.base,
            lightweight: true,
            feet: 'detachable',
            footLatticeX: 'half',
          },
        },
      ],
    ])('leaves it off on a %s bin, where the worker builds no floor text', (_name, over) => {
      expect(floorZones(over).has('text')).toBe(false);
    });
  });

  describe('lid text', () => {
    const withLid = (lid: Partial<ActiveZonesParams['lid']>, lidText?: string) =>
      computeActiveZones({
        ...baseParams,
        base: { style: 'standard', stackingLip: true },
        lid: { enabled: true, ...lid },
        ...(lidText !== undefined ? { surfaceText: { lidText } } : {}),
      });
    const element = {
      shape: 'text',
      engraveLabel: true,
      label: 'AB',
    };

    it('activates the text zone for a lid caption or a lid text element', () => {
      expect(withLid({}, 'Cables').has('text')).toBe(true);
      expect(withLid({ cutouts: [element] }).has('text')).toBe(true);
      expect(withLid({}, '  ').has('text')).toBe(false);
    });

    it('gates lid text elements like the caption, except on a sliding lid', () => {
      expect(withLid({ stackableTop: true, cutouts: [element] }).has('text')).toBe(false);
      const slide = computeActiveZones({
        ...baseParams,
        lid: { enabled: true, attachment: 'slide', cutouts: [element] },
      });
      expect(slide.has('lid')).toBe(true);
      expect(slide.has('text')).toBe(true);
    });

    it('mirrors the lid gates: a full stack grid leaves no face for the caption', () => {
      expect(withLid({ stackableTop: true }, 'Cables').has('text')).toBe(false);
      expect(withLid({ stackableTop: true, stackLipOnly: true }, 'Cables').has('text')).toBe(true);
      expect(withLid({ enabled: false }, 'Cables').has('text')).toBe(false);
    });
  });

  it('counts socket plates, whose captions and icons print in the Text colour', () => {
    const socketTabs = (compartments: Partial<ActiveZonesParams['compartments']>) =>
      computeActiveZones({
        ...baseParams,
        label: { enabled: true, mode: 'socket' },
        compartments: { cells: [0], ...compartments },
      });
    expect(socketTabs({ compartmentTexts: ['M3'] }).has('text')).toBe(true);
    expect(socketTabs({ labelIcons: ['bolt'] }).has('text')).toBe(true);
    expect(socketTabs({ labelIcons: [null] }).has('text')).toBe(false);

    const plateOnly = computeActiveZones({
      ...baseParams,
      cutouts: [{ engraveLabel: true, labelMode: 'socket', label: '', labelIcon: 'bolt' }],
    });
    expect(plateOnly.has('text')).toBe(true);
  });

  it('skips lettering that is not built: hidden cutouts, spanning plate icons, polygon tabs', () => {
    expect(
      computeActiveZones({
        ...baseParams,
        cutouts: [{ engraveLabel: true, hidden: true, label: 'M3' }],
      }).has('text')
    ).toBe(false);
    expect(
      computeActiveZones({
        ...baseParams,
        label: { enabled: true, mode: 'socket', span: true },
        compartments: { cells: [0], labelIcons: ['bolt'] },
      }).has('text')
    ).toBe(false);
    expect(
      computeActiveZones({
        ...baseParams,
        label: { enabled: true },
        compartments: { cells: [0], compartmentTexts: ['M3'] },
        cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
      }).has('text')
    ).toBe(false);
  });

  it('offers no lid lip cells for a separately printed stack plate', () => {
    const zones = computeActiveZones({
      ...baseParams,
      base: { style: 'standard', stackingLip: true },
      lid: { enabled: true, stackableTop: true, separateStackPlate: true },
    });
    expect(zones.has('lid')).toBe(true);
    expect([...zones].some((z) => z.startsWith('lidLip:'))).toBe(false);
  });

  it('activates the text zone for a repeat whose captions live only in its label list', () => {
    const repeat = (labels: string[]) =>
      computeActiveZones({
        ...baseParams,
        cutouts: [{ engraveLabel: true, label: '', array: { labels } }],
      });
    expect(repeat(['M3', 'M4']).has('text')).toBe(true);
    expect(repeat(['', ' ']).has('text')).toBe(false);
  });
});

describe('topAccentCutZ', () => {
  it('hangs the band down from the mesh top', () => {
    expect(topAccentCutZ({ enabled: true, heightMm: 2, color: '#000' }, 25)).toBe(23);
  });

  it('returns null when disabled, non-positive, or the mesh top is not finite', () => {
    expect(topAccentCutZ({ enabled: false, heightMm: 2, color: '#000' }, 25)).toBeNull();
    expect(topAccentCutZ({ enabled: true, heightMm: 0, color: '#000' }, 25)).toBeNull();
    expect(topAccentCutZ({ enabled: true, heightMm: 2, color: '#000' }, -Infinity)).toBeNull();
  });
});

describe('accentCutPlanes with a bottom band on the floor', () => {
  it('ends a taller top band at the floor', () => {
    const wall = [0, 0, 0, 10, 0, 0, 10, 0, 20];
    const bands = (heightMode?: 'floor'): FeatureColorConfig => ({
      ...DEFAULT_FEATURE_COLOR_CONFIG,
      topAccent: { enabled: true, heightMm: 18, color: '#ff0000' },
      bottomAccent: { enabled: true, heightMm: 7, color: '#0000ff', heightMode },
    });
    expect(accentCutPlanes(bands('floor'), wall, [])).toEqual({ topZ: 7, bottomZ: 7 });
    expect(accentCutPlanes(bands(), wall, [])).toEqual({ topZ: 2, bottomZ: 2 });
  });
});

describe('bottomAccentCutZ', () => {
  it('rises from the mesh bottom', () => {
    expect(bottomAccentCutZ({ enabled: true, heightMm: 3, color: '#000' }, 0)).toBe(3);
    // A tray skirt puts the mesh bottom below zero; the band follows it.
    expect(bottomAccentCutZ({ enabled: true, heightMm: 3, color: '#000' }, -1.2)).toBeCloseTo(1.8);
  });

  it('returns null when absent, disabled, non-positive, or the bottom is not finite', () => {
    expect(bottomAccentCutZ(undefined, 0)).toBeNull();
    expect(bottomAccentCutZ({ enabled: false, heightMm: 3, color: '#000' }, 0)).toBeNull();
    expect(bottomAccentCutZ({ enabled: true, heightMm: 0, color: '#000' }, 0)).toBeNull();
    expect(bottomAccentCutZ({ enabled: true, heightMm: 3, color: '#000' }, Infinity)).toBeNull();
  });
});

describe('accentCutPlanes', () => {
  // A 0..20mm tall body.
  const mesh = new Float32Array([0, 0, 0, 1, 1, 10, 2, 2, 20]);

  it('is null on both planes when neither band is live, without scanning', () => {
    expect(accentCutPlanes(colors(), mesh, [])).toEqual({ topZ: null, bottomZ: null });
  });

  it('resolves each band against its own end of the mesh', () => {
    const cuts = accentCutPlanes(
      colors({
        topAccent: { enabled: true, heightMm: 2, color: '#ff0000' },
        bottomAccent: { enabled: true, heightMm: 5, color: '#0000ff' },
      }),
      mesh,
      []
    );
    expect(cuts).toEqual({ topZ: 18, bottomZ: 5 });
  });

  it('clamps the bottom plane up to the top plane so the bands tile, never overlap', () => {
    // 19mm of bottom band under a 2mm top band on a 20mm body: the bottom would
    // reach z=19, past the top's plane at z=18. Both settle on 18 and tile.
    const cuts = accentCutPlanes(
      colors({
        topAccent: { enabled: true, heightMm: 2, color: '#ff0000' },
        bottomAccent: { enabled: true, heightMm: 19, color: '#0000ff' },
      }),
      mesh,
      []
    );
    expect(cuts).toEqual({ topZ: 18, bottomZ: 18 });
  });

  it('leaves an oversized lone bottom band unclamped — nothing to collide with', () => {
    const cuts = accentCutPlanes(
      colors({ bottomAccent: { enabled: true, heightMm: 19, color: '#0000ff' } }),
      mesh,
      []
    );
    expect(cuts).toEqual({ topZ: null, bottomZ: 19 });
  });

  describe('text does not move the planes', () => {
    const bands = colors({
      topAccent: { enabled: true, heightMm: 2, color: '#ff0000' },
      bottomAccent: { enabled: true, heightMm: 5, color: '#0000ff' },
    });
    const withGlyphs = new Float32Array([
      ...mesh,
      ...[0, 0, 20, 1, 1, 21, 2, 2, 20],
      ...[0, 0, 0, 1, 1, -1, 2, 2, 0],
    ]);
    const glyphs = [{ start: 3, count: 6, tag: FeatureTag.TEXT }];

    it('counts glyphs that carry no text tag, so the tag is what excludes them', () => {
      expect(accentCutPlanes(bands, withGlyphs, [])).toEqual({ topZ: 19, bottomZ: 4 });
    });

    it('measures both bands from the model on the flat buffer', () => {
      expect(accentCutPlanes(bands, withGlyphs, glyphs)).toEqual({ topZ: 18, bottomZ: 5 });
    });

    it('measures both bands from the model on the indexed buffer', () => {
      // Reversed, so reading the corners in vertex order would pick the glyphs.
      const reversed = new Uint32Array([8, 7, 6, 5, 4, 3, 2, 1, 0]);
      const lastTriIsBody = [{ start: 0, count: 6, tag: FeatureTag.TEXT }];
      expect(accentCutPlanes(bands, withGlyphs, lastTriIsBody, reversed)).toEqual({
        topZ: 18,
        bottomZ: 5,
      });
    });

    it('paints nothing when the mesh is all text', () => {
      const allText = [{ start: 0, count: 9, tag: FeatureTag.TEXT }];
      expect(accentCutPlanes(bands, withGlyphs, allText)).toEqual({ topZ: null, bottomZ: null });
    });
  });
});

describe('withAccentZones', () => {
  it('returns the input untouched when there is nothing to add', () => {
    const zones = new Set<'body'>(['body']);
    expect(withAccentZones(zones, { topZ: null, bottomZ: null })).toBe(zones);
  });

  it('unions in each live band a caller left out', () => {
    const zones = withAccentZones(new Set(['body' as const]), { topZ: 18, bottomZ: 3 });
    expect(zones.has('topAccent')).toBe(true);
    expect(zones.has('bottomAccent')).toBe(true);
  });
});

describe('bottomAccent zone', () => {
  it('reads body when the band is absent, so an unused zone dedups away', () => {
    expect(getZoneColor(colors(), 'bottomAccent')).toBe(SINGLE);
    expect(resolveColorMapping(colors()).colors).toEqual([SINGLE]);
  });

  it('reads its own colour once present', () => {
    const c = colors({ bottomAccent: { enabled: true, heightMm: 3, color: '#123456' } });
    expect(getZoneColor(c, 'bottomAccent')).toBe('#123456');
    expect(isSingleColor(c, ['body', 'bottomAccent'])).toBe(false);
  });

  it('takes the last ZONE_ORDER slot so no existing zone index moves', () => {
    expect(ZONE_ORDER[ZONE_ORDER.length - 1]).toBe('bottomAccent');
    expect(zoneIndex('body')).toBe(0);
    expect(zoneIndex('topAccent')).toBe(ZONE_ORDER.indexOf('topAccent'));
  });
});

// The lid's own top lip. Its cells are a separate zone family from the bin
// lip's because the two live on different objects — a shared family would make
// one stored colour paint both.
describe('lid lip colour zones', () => {
  const stackableLidParams = {
    base: { style: 'standard' as const, stackingLip: true },
    label: { enabled: false },
    scoop: { enabled: false },
    lid: { enabled: true, stackableTop: true },
    compartments: { cells: [0] },
  };

  it('activates the lid lip cells only on a stackable lid', () => {
    const zones = computeActiveZones(stackableLidParams);
    expect(zones.has('lidLip:frontLeft:0')).toBe(true);

    const flatTop = computeActiveZones({
      ...stackableLidParams,
      lid: { enabled: true, stackableTop: false },
    });
    // A flat-topped lid builds no LID_LIP geometry, so the control would do
    // nothing.
    expect(flatTop.has('lidLip:frontLeft:0')).toBe(false);
    expect(flatTop.has('lid')).toBe(true);
  });

  it('falls back to the lid colour when no grid is stored', () => {
    const colors = { ...DEFAULT_FEATURE_COLOR_CONFIG, lid: '#123456' };
    expect(colors.lidLip).toBeUndefined();
    expect(getZoneColor(colors, 'lidLip:backRight:2')).toBe('#123456');
  });

  // The regression this guards: both families reach the same `default` arm of
  // `getZoneColor`, so a missing lid branch silently returns the BIN lip's
  // colour and the two grids appear welded together.
  it('never reads a lid cell from the bin lip grid', () => {
    const colors = {
      ...DEFAULT_FEATURE_COLOR_CONFIG,
      lid: '#123456',
      lip: { corners: 1 as const, bands: 1 as const, cells: makeUniformLipCells('#ff0000') },
    };
    expect(getZoneColor(colors, 'lidLip:frontLeft:0')).toBe('#123456');
    expect(getZoneColor(colors, 'lip:frontLeft:0')).toBe('#ff0000');
  });

  it('gives the two families disjoint material slots', () => {
    expect(zoneIndex('lidLip:frontLeft:0')).not.toBe(zoneIndex('lip:frontLeft:0'));
  });
});
