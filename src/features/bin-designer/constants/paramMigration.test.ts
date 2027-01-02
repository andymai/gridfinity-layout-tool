import { describe, it, expect } from 'vitest';
import {
  migrateWalls,
  migrateParams,
  extractStyleDefaults,
  STYLE_DEFAULT_OMIT_KEYS,
} from './paramMigration';
import { HANDLED_KEYS, STORED_AS_IS } from './paramMigrationKeys';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT } from './defaults';
import { migrateCutout } from './paramMigrationCutouts';
import type { Cutout, LidConfig } from '../types';
import {
  FLOOR_PATTERN_TYPES,
  MAX_GROUP_NAME_LENGTH,
  MAX_PARENT_GROUPS,
  WALL_PATTERN_TYPES,
} from '../types';
import { DESIGNER_CONSTRAINTS } from './gridfinity';
import { LID_TOP_THICKNESS_MAX_MM } from '../types';
import { MAX_CUTOUT_CORNER_RADIUS } from '@/shared/utils/wallCutoutPosition';
import { validateBinParams } from '../utils/validation';
import { makeUniformLipCells } from '../types/featureColors';
import { lidTopAboveRimMm } from '@/shared/printSettings/assembledHeight';
import { DEFAULT_SLIDE_CONFIG } from '../types/slide';
import { MAX_RAISED_SHAPES } from '../types/raisedShape';
import { DEFAULT_DETACHABLE_PIN_DIAMETER_MM, DEFAULT_TRAY_BOTTOM } from '../types/base';
import { expectOk } from '@/test/testUtils';
import { EXAMPLE_DESIGNS } from '../data/examples';
import { communityParamsFingerprint } from '../../../../api/_lib/communityStore';
import {
  resolveFloorTextStyle,
  resolveLidTextStyle,
  resolveTextStyle,
  resolveWallTextStyle,
} from '../types/text';
import type { BinParams, CutoutArrayConfig } from '../types';

type MigrateInput = Parameters<typeof migrateParams>[0];

const defaults = DEFAULT_BIN_PARAMS.walls;

describe('Nesting body migration', () => {
  it('preserves saved Nesting geometry without adding fields to existing designs', () => {
    expect(migrateParams(DEFAULT_BIN_PARAMS).base.trayBottom).toBeUndefined();
    const saved: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: {
          ...DEFAULT_TRAY_BOTTOM,
          floorAtBed: true,
          attachment: 'magnetic',
        },
      },
    };
    expect(migrateParams(JSON.parse(JSON.stringify(saved)) as BinParams).base.trayBottom).toEqual(
      saved.base.trayBottom
    );
    const raised = migrateParams({
      ...saved,
      base: {
        ...saved.base,
        trayBottom: {
          ...DEFAULT_TRAY_BOTTOM,
          floorAtBed: false,
        },
      },
    });
    expect(raised.base.trayBottom).not.toHaveProperty('floorAtBed');
  });
});

describe('Lid base attachment migration', () => {
  const trayWith = (attachment: string, extraHeightMm = 0) =>
    migrateParams({
      ...DEFAULT_BIN_PARAMS,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, extraHeightMm, attachment },
      },
    } as unknown as BinParams).base.trayBottom;

  it('loads a sliding or hinged Lid base as Friction, which is the joint it printed', () => {
    expect(trayWith('slide', 5)).toMatchObject({ attachment: 'friction', extraHeightMm: 5 });
    expect(trayWith('hinge')?.attachment).toBe('friction');
  });

  it('keeps the three joints that fit over a lip', () => {
    for (const attachment of ['friction', 'clickRails', 'magnetic']) {
      expect(trayWith(attachment)?.attachment).toBe(attachment);
    }
  });
});

describe('lid fit clearance migration', () => {
  const lidWith = (mateClearanceMm: unknown) =>
    migrateParams({
      ...DEFAULT_BIN_PARAMS,
      lid: { ...DEFAULT_BIN_PARAMS.lid, attachment: 'magnetic', mateClearanceMm },
    } as unknown as BinParams).lid;

  it('keeps a stored clearance through a JSON round trip', () => {
    const lid = lidWith(0.15);
    expect(lid.mateClearanceMm).toBe(0.15);
    const reloaded = migrateParams(
      JSON.parse(JSON.stringify({ ...DEFAULT_BIN_PARAMS, lid })) as BinParams
    );
    expect(reloaded.lid.mateClearanceMm).toBe(0.15);
  });

  it('leaves the key absent for a missing, zero or non-numeric value', () => {
    for (const raw of [undefined, 0, '0.2', Number.NaN]) {
      expect(lidWith(raw).mateClearanceMm).toBeUndefined();
    }
  });

  it('clamps an out-of-range value into 0-0.30 mm', () => {
    expect(lidWith(5).mateClearanceMm).toBe(0.3);
    expect(lidWith(-1).mateClearanceMm).toBeUndefined();
  });
});
const migrate = (raw: Parameters<typeof migrateWalls>[0]): ReturnType<typeof migrateWalls> =>
  migrateWalls(raw, defaults, DISABLED_WALL_CUTOUT);

describe('divider piece fit migration', () => {
  const pieces = (pieceFit: unknown) =>
    migrateParams({
      dividerPieces: {
        ...DEFAULT_BIN_PARAMS.dividerPieces,
        pieceFit,
      } as BinParams['dividerPieces'],
    }).dividerPieces;

  it('adds no piece fit to a design saved without one, so it builds as before', () => {
    expect('pieceFit' in migrateParams({}).dividerPieces).toBe(false);
    expect('pieceFit' in migrateParams(DEFAULT_BIN_PARAMS).dividerPieces).toBe(false);
  });

  it('keeps a saved piece fit and clamps one outside the range', () => {
    expect(pieces(0.15).pieceFit).toBe(0.15);
    expect(pieces(2).pieceFit).toBe(DESIGNER_CONSTRAINTS.MAX_DIVIDER_PIECE_FIT);
    expect(pieces(-1).pieceFit).toBe(DESIGNER_CONSTRAINTS.MIN_DIVIDER_PIECE_FIT);
  });

  it('drops a piece fit that is not a number', () => {
    expect('pieceFit' in pieces('0.2')).toBe(false);
    expect('pieceFit' in pieces(Number.NaN)).toBe(false);
  });
});

describe('migrateWalls', () => {
  it('returns the defaults when input is undefined', () => {
    expect(migrate(undefined)).toBe(defaults);
  });

  it.each([null, 0, 12, 'walls', true])('returns the defaults for the non-object %j', (raw) => {
    expect(migrate(raw as unknown as Parameters<typeof migrate>[0])).toBe(defaults);
  });

  it('expands legacy numeric sides into WallCutout objects', () => {
    const result = migrate({ front: 12, back: 0 });
    expect(result.front.enabled).toBe(true);
    expect(result.front.width).toBe(12);
    expect(result.front.depth).toBe(100);
    expect(result.back.enabled).toBe(false);
    expect(result.back.width).toBe(0);
    expect(result.enabled).toBe(true);
  });

  it('leaves all sides disabled when every legacy number is zero', () => {
    const result = migrate({ front: 0, back: 0, left: 0, right: 0 });
    expect(result.enabled).toBe(false);
  });

  it('merges current object-form sides with defaults', () => {
    const result = migrate({
      enabled: true,
      front: { enabled: true, width: 20, depth: 30 },
    });
    expect(result.enabled).toBe(true);
    expect(result.front.width).toBe(20);
    expect(result.front.depth).toBe(30);
    // Unspecified sides fall back to defaults
    expect(result.back).toEqual(defaults.back);
  });

  it('backfills enabled from non-zero dims when the field is absent', () => {
    const result = migrate({ front: { width: 15, depth: 40 } });
    expect(result.front.enabled).toBe(true);
  });

  it('rejects an invalid shape and falls back to the default', () => {
    const result = migrate({ shape: 'bogus' as never });
    expect(result.shape).toBe(defaults.shape);
  });
});

/** Expected migrated lip: a uniform 1×1 grid of `hex`. */
function uniformLip(hex: string) {
  return { corners: 1, bands: 1, cells: makeUniformLipCells(hex) };
}

describe('extractStyleDefaults', () => {
  it('omits every per-design geometry key', () => {
    const result = extractStyleDefaults(DEFAULT_BIN_PARAMS);
    for (const key of STYLE_DEFAULT_OMIT_KEYS) {
      expect(result).not.toHaveProperty(key);
    }
  });

  it('keeps reusable style and dimension preferences', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 1.5,
      depth: 3,
      height: 6,
      wallThickness: 2.4,
    };
    const result = extractStyleDefaults(params);
    expect(result.width).toBe(1.5);
    expect(result.depth).toBe(3);
    expect(result.height).toBe(6);
    expect(result.wallThickness).toBe(2.4);
    expect(result.base).toEqual(DEFAULT_BIN_PARAMS.base);
    expect(result.label).toEqual(DEFAULT_BIN_PARAMS.label);
    expect(result.lid).toEqual(DEFAULT_BIN_PARAMS.lid);
    expect(result.featureColors).toEqual(DEFAULT_BIN_PARAMS.featureColors);
  });

  it('does not mutate the input params', () => {
    const before = JSON.stringify(DEFAULT_BIN_PARAMS);
    extractStyleDefaults(DEFAULT_BIN_PARAMS);
    expect(JSON.stringify(DEFAULT_BIN_PARAMS)).toBe(before);
  });

  it('produces a partial that migrateParams re-completes to a valid bin', () => {
    const partial = extractStyleDefaults({
      ...DEFAULT_BIN_PARAMS,
      compartments: { cols: 2, rows: 2, thickness: 1.6, cells: [0, 1, 2, 3] },
    });
    const completed = migrateParams(partial);
    expectOk(validateBinParams(completed));
    // Stripped compartments fall back to the factory single cell.
    expect(completed.compartments).toEqual(DEFAULT_BIN_PARAMS.compartments);
  });
});

describe('migrateParams', () => {
  it('drops orphaned mesh cutouts and unreferenced mesh assets together', () => {
    const asset = {
      name: 'wrench',
      data: 'AAAA',
      triangleCount: 12,
      sizeMm: { x: 20, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 10 },
        ],
      ],
    };
    const meshCutout = {
      id: 'mesh-1',
      shape: 'mesh',
      meshId: 'kept',
      x: 0,
      y: 0,
      width: 20,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    } as const;
    const orphanCutout = { ...meshCutout, id: 'mesh-2', meshId: 'ghost' };

    const result = migrateParams({
      cutouts: [meshCutout, orphanCutout],
      meshAssets: { kept: asset, unreferenced: asset },
    });

    expect(result.cutouts.map((c) => c.id)).toEqual(['mesh-1']);
    expect(Object.keys(result.meshAssets ?? {})).toEqual(['kept']);
  });

  it('keeps a mesh cutout whose asset is a ref, file present or not', () => {
    const ref = {
      name: 'wrench',
      hash: 'b'.repeat(64),
      triangleCount: 12,
      sizeMm: { x: 20, y: 10, z: 5 },
      bytes: 512,
    };
    const meshCutout = {
      id: 'mesh-1',
      shape: 'mesh',
      meshId: 'kept',
      x: 0,
      y: 0,
      width: 20,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    } as const;

    const result = migrateParams({ cutouts: [meshCutout], meshAssets: { kept: ref } });

    expect(result.cutouts.map((c) => c.id)).toEqual(['mesh-1']);
    expect(result.meshAssets).toEqual({ kept: ref });
  });

  it('clears meshAssets entirely when nothing references it', () => {
    const asset = {
      name: 'wrench',
      data: 'AAAA',
      triangleCount: 12,
      sizeMm: { x: 20, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 10 },
        ],
      ],
    };
    const result = migrateParams({ meshAssets: { stray: asset } });
    expect(result.meshAssets).toBeUndefined();
  });

  it('should handle legacy boolean scoop: true', () => {
    const result = migrateParams({ scoop: true as any });
    expect(result.scoop).toEqual({ ...DEFAULT_BIN_PARAMS.scoop, enabled: true, radius: 'auto' });
  });

  it('should handle legacy boolean scoop: false', () => {
    const result = migrateParams({ scoop: false as any });
    expect(result.scoop).toEqual({ ...DEFAULT_BIN_PARAMS.scoop, enabled: false, radius: 'auto' });
  });

  it('should pass through valid ScoopConfig and backfill new defaults', () => {
    const config = { enabled: true, radius: 10 };

    const result = migrateParams({ scoop: config });
    // radius/run stay untouched; style + autoMaxHeight backfill from defaults so
    // legacy single-value designs keep rendering as a symmetric quarter shape.
    expect(result.scoop).toEqual({ ...DEFAULT_BIN_PARAMS.scoop, enabled: true, radius: 10 });
    expect(result.scoop.run).toBeUndefined();
  });

  it('should fill missing ScoopConfig fields with defaults', () => {
    const result = migrateParams({ scoop: { enabled: true } as any });
    expect(result.scoop.radius).toBe('auto');
  });

  it('should produce valid params from empty input', () => {
    const result = migrateParams({});
    expectOk(validateBinParams(result));
  });

  it('backfills fractional edge defaults to "end" for legacy designs', () => {
    const result = migrateParams({ width: 2.5 });
    expect(result.fractionalEdgeX).toBe('end');
    expect(result.fractionalEdgeY).toBe('end');
  });

  it('keeps labelSupportsInLabelColor only while it is true', () => {
    const colors = (value: unknown) =>
      migrateParams({ featureColors: { labelSupportsInLabelColor: value } }).featureColors;
    expect(colors(true).labelSupportsInLabelColor).toBe(true);
    expect('labelSupportsInLabelColor' in colors(false)).toBe(false);
    expect('labelSupportsInLabelColor' in colors(undefined)).toBe(false);
    expect('labelSupportsInLabelColor' in colors('yes')).toBe(false);
  });

  it('leaves surfaceText absent for pre-feature designs', () => {
    const result = migrateParams({ width: 2, depth: 2 });
    expect(result.surfaceText).toBeUndefined();
  });

  it('moves the shared surface style into the wall, lid and floor layers', () => {
    const legacy = {
      walls: { front: 'Front', left: 'Left' },
      wallFaces: { left: 'inside' },
      lidText: 'Lid',
      floorText: 'Floor',
      style: { mode: 'emboss', anchor: 'top-left', depth: 0.8, font: 'poppins' },
      lidStyle: { depth: 0.5 },
      floorStyle: { anchor: 'center' },
      insideStyle: { anchor: 'top' },
      wallStyles: { front: { textCase: 'upper' } },
    } as const;
    const defaults = DEFAULT_BIN_PARAMS.textDefaults;
    const before = {
      front: resolveTextStyle(defaults, legacy.style, legacy.wallStyles.front),
      left: resolveTextStyle(defaults, legacy.style, legacy.insideStyle),
      lid: resolveTextStyle(defaults, legacy.style, legacy.lidStyle),
      floor: resolveTextStyle(defaults, legacy.style, legacy.floorStyle),
    };

    const surfaceText = migrateParams({ surfaceText: legacy }).surfaceText;

    expect(surfaceText).not.toHaveProperty('style');
    expect(resolveWallTextStyle(defaults, surfaceText, 'front')).toEqual(before.front);
    expect(resolveWallTextStyle(defaults, surfaceText, 'left')).toEqual(before.left);
    expect(resolveLidTextStyle(defaults, surfaceText)).toEqual(before.lid);
    expect(resolveFloorTextStyle(defaults, surfaceText)).toEqual(before.floor);
    // A value the surface layer already held stays.
    expect(surfaceText?.lidStyle?.depth).toBe(0.5);
    expect(surfaceText?.floorStyle?.anchor).toBe('center');
    expect(migrateParams({ surfaceText }).surfaceText).toEqual(surfaceText);
  });

  it('moves the shared style only into layers whose surface has text', () => {
    expect(
      migrateParams({ surfaceText: { walls: { back: 'B' }, style: { mode: 'emboss' } } })
        .surfaceText
    ).toEqual({ walls: { back: 'B' }, allWallsStyle: { mode: 'emboss' } });
  });

  it('lands a legacy wallAlign in the new layers', () => {
    const surfaceText = migrateParams({
      surfaceText: { walls: { front: 'F' }, lidText: 'Lid', wallAlign: 'top' },
    } as any).surfaceText;
    expect(surfaceText).toEqual({
      walls: { front: 'F' },
      lidText: 'Lid',
      allWallsStyle: { anchor: 'top' },
      lidStyle: { anchor: 'top' },
    });
    expect(migrateParams({ surfaceText }).surfaceText).toEqual(surfaceText);
  });

  it('preserves valid surfaceText and clamps overlong strings', () => {
    const result = migrateParams({
      surfaceText: { lidText: 'Cables', style: { mode: 'emboss' } },
    });
    expect(result.surfaceText).toEqual({ lidText: 'Cables', lidStyle: { mode: 'emboss' } });

    const clamped = migrateParams({ surfaceText: { lidText: 'x'.repeat(60) } });
    expect(clamped.surfaceText?.lidText).toHaveLength(50);
  });

  it('keeps a flat text mode on every layer that stores one', () => {
    const result = migrateParams({
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'flat' },
      label: { ...DEFAULT_BIN_PARAMS.label, textStyle: { mode: 'flat' } },
      surfaceText: { walls: { front: 'AB' }, style: { mode: 'flat' } },
    });
    expect(result.textDefaults.mode).toBe('flat');
    expect(result.label.textStyle?.mode).toBe('flat');
    expect(result.surfaceText?.allWallsStyle?.mode).toBe('flat');
  });

  it('keeps floor text that follows the bin, also with no text of its own', () => {
    const load = (surfaceText: unknown) =>
      migrateParams({ surfaceText } as Parameters<typeof migrateParams>[0]).surfaceText;
    expect(load({ floorTextFromBin: true })).toEqual({ floorTextFromBin: true });
    expect(load({ floorText: 'M3', floorTextFromBin: true })).toEqual({
      floorText: 'M3',
      floorTextFromBin: true,
    });
    expect(load({ floorText: 'M3' })).toEqual({ floorText: 'M3' });
    for (const junk of [false, 'yes', 1, null]) {
      expect(load({ floorText: 'M3', floorTextFromBin: junk })).toEqual({ floorText: 'M3' });
      expect(load({ floorTextFromBin: junk })).toBeUndefined();
    }
  });

  it('collapses empty/junk surfaceText to undefined', () => {
    expect(migrateParams({ surfaceText: {} } as any).surfaceText).toBeUndefined();
    expect(migrateParams({ surfaceText: { lidText: '   ' } } as any).surfaceText).toBeUndefined();
    expect(migrateParams({ surfaceText: { style: {} } } as any).surfaceText).toBeUndefined();
    expect(migrateParams({ surfaceText: 'label' } as any).surfaceText).toBeUndefined();
    expect(migrateParams({ surfaceText: { lidText: 42 } } as any).surfaceText).toBeUndefined();
  });

  it('keeps a quarter-turn lid text rotation and drops anything else', () => {
    expect(
      migrateParams({ surfaceText: { lidText: 'Cables', lidTextRotation: 90 } }).surfaceText
    ).toEqual({ lidText: 'Cables', lidTextRotation: 90 });
    expect(
      migrateParams({ surfaceText: { lidText: 'Cables', lidTextRotation: 0 } }).surfaceText
    ).toEqual({ lidText: 'Cables' });
    for (const junk of [45, '90', -90, null]) {
      expect(
        migrateParams({
          surfaceText: { lidText: 'Cables', lidTextRotation: junk as unknown as 90 },
        }).surfaceText
      ).toEqual({ lidText: 'Cables' });
    }
  });

  it('keeps only inside wall faces, and the inside style only alongside one', () => {
    expect(
      migrateParams({
        surfaceText: {
          walls: { back: 'Spoons' },
          wallFaces: { back: 'inside', front: 'outside', diagonal: 'inside' } as never,
          insideStyle: { anchor: 'top-left' },
        },
      }).surfaceText
    ).toEqual({
      walls: { back: 'Spoons' },
      wallFaces: { back: 'inside' },
      insideStyle: { anchor: 'top-left' },
    });
    expect(
      migrateParams({
        surfaceText: {
          walls: { back: 'Spoons' },
          wallFaces: { back: 'outside' },
          insideStyle: { anchor: 'top-left' },
        },
      }).surfaceText
    ).toEqual({ walls: { back: 'Spoons' } });
  });

  it('trims persisted lid text so store, worker, and geometry agree', () => {
    const result = migrateParams({ surfaceText: { lidText: '  Cables  ' } });
    expect(result.surfaceText?.lidText).toBe('Cables');
  });

  it('drops invalid surface-text style fields and keeps valid ones', () => {
    const result = migrateParams({
      surfaceText: {
        lidText: 'ok',
        style: {
          mode: 'blast',
          font: 'comic-sans',
          depth: 0.6,
          margin: 999,
          minFontSize: Number.NaN,
          fontSizeOverride: 'big',
          evil: 1,
        },
      },
    } as any);
    // Only the in-range depth survives; every malformed field is dropped
    // instead of flowing into the BREP worker via resolveLidInputs.
    expect(result.surfaceText).toEqual({ lidText: 'ok', lidStyle: { depth: 0.6 } });

    const allInvalid = migrateParams({
      surfaceText: { style: { mode: 'blast', depth: -1 } },
    } as any);
    expect(allInvalid.surfaceText).toBeUndefined();
  });

  it('extractStyleDefaults drops the per-design surface text', () => {
    const result = extractStyleDefaults({
      ...DEFAULT_BIN_PARAMS,
      surfaceText: { lidText: 'Cables' },
    });
    expect(result).not.toHaveProperty('surfaceText');
  });

  it('preserves wall texts, dropping unknown sides and blank values', () => {
    const result = migrateParams({
      surfaceText: {
        walls: { front: ' Cables ', diagonal: 'nope', back: '   ', left: 'x'.repeat(60) },
        wallAlign: 'top',
      },
    } as any);
    // Kept sides are clamped AND trimmed, like the lid text.
    expect(result.surfaceText?.walls).toEqual({ front: 'Cables', left: 'x'.repeat(50) });
    // The legacy one-knob alignment folds into the wall style's anchor and the
    // key is dropped. Horizontal was always centred back then, so the three
    // values map exactly and nothing about the design moves.
    expect(result.surfaceText?.wallAlign).toBeUndefined();
    expect(result.surfaceText?.allWallsStyle?.anchor).toBe('top');
  });

  it('folds the legacy wallAlign only where it meant something', () => {
    // 'center' was the implicit default, so it leaves no anchor behind.
    expect(
      migrateParams({ surfaceText: { walls: { front: 'ok' }, wallAlign: 'center' } } as any)
        .surfaceText?.allWallsStyle?.anchor
    ).toBeUndefined();
    // No wall text left: the whole config still collapses, so a pre-feature
    // design serializes byte-identically to before the field existed.
    expect(
      migrateParams({ surfaceText: { walls: { front: '  ' }, wallAlign: 'top' } } as any)
        .surfaceText
    ).toBeUndefined();
    // An unknown value is not an alignment at all.
    expect(
      migrateParams({ surfaceText: { walls: { front: 'ok' }, wallAlign: 'sideways' } } as any)
        .surfaceText?.allWallsStyle?.anchor
    ).toBeUndefined();
    // An anchor already on the style wins: it can only have come from the newer
    // control, which supersedes the knob.
    expect(
      migrateParams({
        surfaceText: {
          walls: { front: 'ok' },
          wallAlign: 'top',
          style: { anchor: 'bottom-left' },
        },
      } as any).surfaceText?.allWallsStyle?.anchor
    ).toBe('bottom-left');
  });

  it('defaults the exterior-wall collar to 0 for legacy designs', () => {
    const result = migrateParams({ width: 2, depth: 2, height: 3 });
    expect(result.extraWallHeightMm).toBe(0);
  });

  it('preserves a valid exterior-wall collar', () => {
    const result = migrateParams({ extraWallHeightMm: 12 });
    expect(result.extraWallHeightMm).toBe(12);
  });

  it('clamps an out-of-range or non-numeric collar', () => {
    expect(migrateParams({ extraWallHeightMm: -5 } as any).extraWallHeightMm).toBe(0);
    expect(migrateParams({ extraWallHeightMm: 9999 } as any).extraWallHeightMm).toBe(
      DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT
    );
    expect(migrateParams({ extraWallHeightMm: 'tall' } as any).extraWallHeightMm).toBe(0);
  });

  it('preserves an explicit fractional edge choice', () => {
    const result = migrateParams({ width: 2.5, fractionalEdgeX: 'start' } as any);
    expect(result.fractionalEdgeX).toBe('start');
    expect(result.fractionalEdgeY).toBe('end');
  });

  it('should produce valid params from legacy format', () => {
    const result = migrateParams({
      width: 2,
      depth: 2,
      height: 3,
      style: 'standard',
      scoop: true as any,
    });
    expectOk(validateBinParams(result));
    expect(result.scoop.enabled).toBe(true);
  });

  it('should preserve all non-migrated fields', () => {
    const result = migrateParams({
      width: 4,
      depth: 5,
      height: 8,
    });
    expect(result.width).toBe(4);
    expect(result.depth).toBe(5);
    expect(result.height).toBe(8);
    expect(result.style).toBe('standard');
  });

  it('should merge label params with defaults', () => {
    const result = migrateParams({ label: { enabled: true, depth: 15 } as any });
    expect(result.label).toEqual({
      enabled: true,
      support: 'bracket',
      depth: 15,
      width: 100,
      alignment: 'left',
      edges: 'back',
      inset: 0,
    });
  });

  it('should migrate legacy dividers to compartments', () => {
    const result = migrateParams({ dividers: { x: 2, y: 1, thickness: 1.5 } });
    expect(result.compartments.cols).toBe(3);
    expect(result.compartments.rows).toBe(2);
    expect(result.compartments.thickness).toBe(1.5);
    expect(result.compartments.cells).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('should migrate legacy number-based walls to WallCutout format', () => {
    const result = migrateParams({ walls: { front: 80, back: 0, left: 50, right: 0 } } as any);
    expect(result.walls.front).toEqual({
      ...DISABLED_WALL_CUTOUT,
      enabled: true,
      width: 80,
      depth: 100,
    });
    expect(result.walls.back).toEqual(DISABLED_WALL_CUTOUT);
    expect(result.walls.left).toEqual({
      ...DISABLED_WALL_CUTOUT,
      enabled: true,
      width: 50,
      depth: 100,
    });
    expect(result.walls.right).toEqual(DISABLED_WALL_CUTOUT);
    expect(result.walls.interior).toEqual(DISABLED_WALL_CUTOUT);
    expect(result.walls.enabled).toBe(true);
  });

  it('should pass through new WallCutout format', () => {
    const walls = {
      enabled: true,
      shape: 'u-shape' as const,
      width: 70,
      depth: 50,
      front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 80, depth: 60 },
      back: DISABLED_WALL_CUTOUT,
      left: DISABLED_WALL_CUTOUT,
      right: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 50, depth: 40 },
      interior: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 70, depth: 50 },
    };
    const result = migrateParams({ walls });
    expect(result.walls).toEqual(walls);
  });

  it('should not introduce corner radii a design never carried', () => {
    // An absent radius already means "defer to the built-in rule", so
    // backfilling it would rewrite every saved design to say what it already
    // said — and change the community dedupe fingerprint of every built-in
    // example along with it.
    const walls = {
      enabled: true,
      shape: 'u-shape' as const,
      width: 70,
      depth: 50,
      front: { ...DISABLED_WALL_CUTOUT, enabled: true, width: 80, depth: 60 },
      back: DISABLED_WALL_CUTOUT,
      left: DISABLED_WALL_CUTOUT,
      right: DISABLED_WALL_CUTOUT,
      interior: DISABLED_WALL_CUTOUT,
    };
    const result = migrateParams({ walls });
    expect('cornerRadiusTop' in result.walls).toBe(false);
    expect('cornerRadiusTop' in result.walls.front).toBe(false);
    expect('cornerRadiusBottom' in result.walls.front).toBe(false);
  });

  it('should bound a crafted corner radius instead of trusting it', () => {
    // Every distinct radius drives a blend the generator has to build, so a
    // value out of range is a payload turning into an unbounded boolean.
    // Null is a real value here and has to survive as one.
    const result = migrateParams({
      walls: {
        enabled: true,
        shape: 'u-shape' as const,
        width: 70,
        depth: 50,
        cornerRadiusTop: 9999,
        front: {
          ...DISABLED_WALL_CUTOUT,
          enabled: true,
          width: 80,
          depth: 60,
          cornerRadiusTop: -4,
          cornerRadiusBottom: null,
        },
        back: DISABLED_WALL_CUTOUT,
        left: DISABLED_WALL_CUTOUT,
        right: DISABLED_WALL_CUTOUT,
        interior: DISABLED_WALL_CUTOUT,
      },
    });
    expect(result.walls.cornerRadiusTop).toBe(MAX_CUTOUT_CORNER_RADIUS);
    expect(result.walls.front.cornerRadiusTop).toBe(0);
    expect(result.walls.front.cornerRadiusBottom).toBeNull();
  });

  it('should fill missing WallCutout fields with defaults', () => {
    const result = migrateParams({ walls: { front: { width: 80 } } } as any);
    expect(result.walls.front).toEqual({ ...DISABLED_WALL_CUTOUT, enabled: true, width: 80 });
    expect(result.walls.back).toEqual(DISABLED_WALL_CUTOUT);
  });

  it('should produce valid params from legacy wall format', () => {
    const result = migrateParams({ walls: { front: 50, back: 80, left: 0, right: 100 } } as any);
    expectOk(validateBinParams(result));
  });

  it('carries a finite wall pattern strut width through and clamps it', () => {
    const kept = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb', scale: 0.5, webThickness: 1.6 },
    });
    expect(kept.wallPattern.webThickness).toBe(1.6);
    const clamped = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb', scale: 0.5, webThickness: 9 },
    });
    expect(clamped.wallPattern.webThickness).toBe(2.4);
  });

  it('leaves the strut width absent when a design never set one', () => {
    const untouched = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb', scale: 0.5 },
    });
    expect('webThickness' in untouched.wallPattern).toBe(false);
    const junk = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb', scale: 0.5, webThickness: 'x' },
    });
    expect('webThickness' in junk.wallPattern).toBe(false);
  });

  it('should migrate legacy eco mode string to wallPattern enabled', () => {
    const result = migrateParams({
      eco: { honeycombWall: { mode: 'pocketed' } },
    });
    expect(result.wallPattern.enabled).toBe(true);
    expect(result.wallPattern.pattern).toBe('honeycomb');
  });

  it('should migrate legacy eco mode "none" to wallPattern disabled', () => {
    const result = migrateParams({
      eco: { honeycombWall: { mode: 'none' } },
    });
    expect(result.wallPattern.enabled).toBe(false);
    expect(result.wallPattern.pattern).toBe('honeycomb');
  });

  it('should migrate legacy eco enabled boolean to wallPattern', () => {
    const result = migrateParams({
      eco: { honeycombWall: { enabled: true } },
    });
    expect(result.wallPattern.enabled).toBe(true);
    expect(result.wallPattern.pattern).toBe('honeycomb');
  });

  it('should preserve new wallPattern field when present', () => {
    const result = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb' },
    });
    expect(result.wallPattern.enabled).toBe(true);
    expect(result.wallPattern.pattern).toBe('honeycomb');
  });

  it('should backfill wallPattern.dividers to false on designs that predate it', () => {
    const result = migrateParams({ wallPattern: { enabled: true, pattern: 'honeycomb' } });
    expect(result.wallPattern.dividers).toBe(false);
  });

  it('should coerce a non-boolean wallPattern.dividers to false', () => {
    const result = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb', dividers: 'yes' },
    });
    expect(result.wallPattern.dividers).toBe(false);
  });

  it('should preserve wallPattern.dividers when opted in', () => {
    const result = migrateParams({
      wallPattern: { enabled: true, pattern: 'honeycomb', dividers: true },
    });
    expect(result.wallPattern.dividers).toBe(true);
  });

  it('should preserve every registered pattern type through migration', () => {
    for (const pattern of WALL_PATTERN_TYPES) {
      const result = migrateParams({ wallPattern: { enabled: true, pattern } });
      expect(result.wallPattern.pattern).toBe(pattern);
    }
  });

  it('should coerce unknown persisted pattern values to honeycomb', () => {
    const result = migrateParams({
      wallPattern: { enabled: true, pattern: 'not-a-pattern' },
    });
    expect(result.wallPattern.pattern).toBe('honeycomb');
  });

  it('should default wallPattern to disabled when neither wallPattern nor eco field is present', () => {
    const result = migrateParams({});
    expect(result.wallPattern.enabled).toBe(false);
    expect(result.wallPattern.pattern).toBe('honeycomb');
  });

  it('should backfill a disabled floorPattern on designs saved before the feature', () => {
    const result = migrateParams({});
    expect(result.floorPattern).toEqual({ enabled: false, pattern: 'round', scale: 0.5 });
  });

  it('should preserve every registered floor pattern type through migration', () => {
    for (const pattern of FLOOR_PATTERN_TYPES) {
      const result = migrateParams({ floorPattern: { enabled: true, pattern } });
      expect(result.floorPattern?.pattern).toBe(pattern);
      expect(result.floorPattern?.enabled).toBe(true);
    }
  });

  it('should coerce a floor pattern the floor cannot tile back to the default', () => {
    // Kumiko lattices are valid wall patterns but only exist wrapped around the
    // perimeter, so a crafted payload naming one must not reach the geometry.
    const result = migrateParams({
      floorPattern: { enabled: true, pattern: 'mitsukude' },
    } as never);
    expect(result.floorPattern?.pattern).toBe('round');
  });

  it('should clamp a crafted floorPattern scale into [0, 1]', () => {
    expect(
      migrateParams({ floorPattern: { enabled: true, pattern: 'round', scale: 42 } }).floorPattern
        ?.scale
    ).toBe(1);
    expect(
      migrateParams({ floorPattern: { enabled: true, pattern: 'round', scale: -3 } }).floorPattern
        ?.scale
    ).toBe(0);
    expect(
      migrateParams({ floorPattern: { enabled: true, pattern: 'round', scale: NaN } }).floorPattern
        ?.scale
    ).toBe(0.5);
  });

  it('should not share wallPattern reference with DEFAULT_WALL_PATTERN_CONFIG', () => {
    const result1 = migrateParams({});
    const result2 = migrateParams({});
    expect(result1.wallPattern).not.toBe(result2.wallPattern);
    expect(result1.wallPattern.sides).not.toBe(result2.wallPattern.sides);
  });

  it('should backfill wallPattern.sides to all four walls (#2966)', () => {
    // Designs saved before per-side selection patterned every wall — a missing
    // `sides` must not be read as "no walls".
    expect(
      migrateParams({ wallPattern: { enabled: true, pattern: 'round' } }).wallPattern.sides
    ).toEqual({ left: true, right: true, front: true, back: true });
  });

  it('should preserve an explicit wallPattern.sides selection', () => {
    expect(
      migrateParams({
        wallPattern: {
          enabled: true,
          pattern: 'round',
          sides: { left: false, right: false, front: true, back: false },
        },
      }).wallPattern.sides
    ).toEqual({ left: false, right: false, front: true, back: false });
  });

  it('should coerce a partial or crafted wallPattern.sides object', () => {
    expect(
      migrateParams({
        wallPattern: { enabled: true, pattern: 'round', sides: { back: false, left: 'yes' } },
      }).wallPattern.sides
    ).toEqual({ left: true, right: true, front: true, back: false });
  });

  it('should handle mixed legacy walls with partial WallCutout objects alongside numbers', () => {
    // Legacy format: at least one side is a number, another is a partial WallCutout object
    const result = migrateParams({
      walls: { front: 80, back: { width: 50, depth: 75 }, left: 0, right: undefined },
    } as any);
    // Number value: front=80 → enabled with depth 100
    expect(result.walls.front).toEqual({
      ...DISABLED_WALL_CUTOUT,
      enabled: true,
      width: 80,
      depth: 100,
    });
    // Object value: back gets merged with defaults and inferred enabled
    expect(result.walls.back.width).toBe(50);
    expect(result.walls.back.depth).toBe(75);
    expect(result.walls.back.enabled).toBe(true);
    // Number zero: left=0 → disabled
    expect(result.walls.left).toEqual(DISABLED_WALL_CUTOUT);
    // Undefined: right → defaults
    expect(result.walls.right).toEqual(DEFAULT_BIN_PARAMS.walls.front);
  });

  it('should migrate legacy base.solid=true to style="solid"', () => {
    const result = migrateParams({
      style: 'standard',
      base: { solid: true } as any,
    });
    expect(result.style).toBe('solid');
  });

  it('should not change style when base.solid is false', () => {
    const result = migrateParams({
      style: 'standard',
      base: { solid: false } as any,
    });
    expect(result.style).toBe('standard');
  });

  it('should not change style when already solid', () => {
    const result = migrateParams({
      style: 'solid',
      base: { solid: true } as any,
    });
    expect(result.style).toBe('solid');
  });

  it('snaps a 5mm-era pin diameter to the current default', () => {
    // Pin holes are cut at a fixed 3mm now; a stored 5 makes unassemblable
    // parts and fails server validation on re-publish.
    const result = migrateParams({
      base: { ...DEFAULT_BIN_PARAMS.base, feetPinDiameter: 5 },
    });
    expect(result.base.feetPinDiameter).toBe(DEFAULT_DETACHABLE_PIN_DIAMETER_MM);
  });

  it('keeps a valid pin diameter and an absent one alone', () => {
    const kept = migrateParams({
      base: { ...DEFAULT_BIN_PARAMS.base, feetPinDiameter: 2.9 },
    });
    expect(kept.base.feetPinDiameter).toBe(2.9);
    const absent = migrateParams({});
    expect(absent.base.feetPinDiameter).toBe(DEFAULT_BIN_PARAMS.base.feetPinDiameter);
  });

  it('should default walls.shape to u-shape when shape is missing', () => {
    const result = migrateParams({
      walls: {
        enabled: true,
        width: 70,
        depth: 50,
        front: { enabled: true, width: 70, depth: 50 },
      } as any,
    });
    expect(result.walls.shape).toBe('u-shape');
  });

  it('should default walls.shape to u-shape when shape is invalid', () => {
    const result = migrateParams({
      walls: {
        enabled: true,
        shape: 'invalid-shape',
        width: 70,
        depth: 50,
        front: { enabled: true, width: 70, depth: 50 },
      } as any,
    });
    expect(result.walls.shape).toBe('u-shape');
  });

  it('backfills handles with defaults for old designs', () => {
    const old = { width: 2, depth: 2, height: 3 }; // no handles field
    const result = migrateParams(old);
    expect(result.handles).toEqual(DEFAULT_BIN_PARAMS.handles);
  });

  it('migrates legacy handle config (ledge → hole) with nested side merging', () => {
    const old = {
      width: 2,
      depth: 2,
      height: 3,
      handles: {
        enabled: true,
        depth: 12, // legacy field — should be stripped
        width: 80,
        filletRadius: 6, // legacy field — should be stripped
        front: { enabled: false },
        // back, left, right omitted — should get defaults
      },
    };
    const result = migrateParams(old as any);
    expect(result.handles.enabled).toBe(true);
    expect(result.handles.width).toBe(80); // preserved
    expect(result.handles.height).toBe(15); // default (legacy depth stripped)
    expect(result.handles.cornerRadius).toBe(10); // default (legacy fillet stripped)
    expect(result.handles.front.enabled).toBe(false);
    expect(result.handles.back.enabled).toBe(false); // default
    expect(result.handles.left.enabled).toBe(true); // default
    // Verify legacy fields are not present on migrated config
    expect('depth' in result.handles).toBe(false);
    expect('filletRadius' in result.handles).toBe(false);
  });

  it('should preserve valid walls.shape values', () => {
    const resultScoop = migrateParams({
      walls: {
        enabled: true,
        shape: 'scoop',
        width: 70,
        depth: 50,
        front: { enabled: true, width: 70, depth: 50 },
      } as any,
    });
    expect(resultScoop.walls.shape).toBe('scoop');

    const resultFunnel = migrateParams({
      walls: {
        enabled: true,
        shape: 'funnel',
        width: 70,
        depth: 50,
        front: { enabled: true, width: 70, depth: 50 },
      } as any,
    });
    expect(resultFunnel.walls.shape).toBe('funnel');

    const resultUShape = migrateParams({
      walls: {
        enabled: true,
        shape: 'u-shape',
        width: 70,
        depth: 50,
        front: { enabled: true, width: 70, depth: 50 },
      } as any,
    });
    expect(resultUShape.walls.shape).toBe('u-shape');
  });

  it('keeps a bottom band on the floor, and drops a mode that it does not know', () => {
    const band = (bottomAccent: Record<string, unknown>) =>
      migrateParams({
        featureColors: { ...DEFAULT_BIN_PARAMS.featureColors, bottomAccent },
      }).featureColors.bottomAccent;
    const fixed = { enabled: true, heightMm: 2, color: '#222222' };
    const following = band({ ...fixed, heightMode: 'floor' });
    expect(following).toMatchObject({ heightMode: 'floor' });
    expect(following?.heightMm).toBeGreaterThan(5);
    expect(band({ ...fixed, heightMode: 'roof' })).toEqual(fixed);
    expect(band(fixed)).toEqual(fixed);
  });

  it('loads a design with an empty bottom band', () => {
    const featureColors = { ...DEFAULT_BIN_PARAMS.featureColors, bottomAccent: null };
    const load = () => migrateParams({ featureColors } as unknown as Partial<BinParams>);
    expect(load().featureColors.bottomAccent?.enabled).toBe(false);
  });

  it('should provide default featureColors when absent', () => {
    const result = migrateParams({});
    expect(result.featureColors).toEqual({
      enabled: false,
      body: '#d4d8dc',
      lip: uniformLip('#d4d8dc'),
      labelTab: '#d4d8dc',
      base: '#d4d8dc',
      scoop: '#d4d8dc',
      dividers: '#d4d8dc',
      text: '#d4d8dc',
      lid: '#d4d8dc',
      topAccent: { enabled: false, heightMm: 2, color: '#d4d8dc' },
    });
  });

  it('backfills a disabled topAccent (body color) for designs predating it', () => {
    const legacy = {
      enabled: true,
      body: '#112233',
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    const result = migrateParams({ featureColors: legacy });
    expect(result.featureColors.topAccent).toEqual({
      enabled: false,
      heightMm: 2,
      color: '#112233',
    });
  });

  it('preserves a persisted topAccent and clamps a bad height to the default', () => {
    const withAccent = {
      enabled: true,
      topAccent: { enabled: true, heightMm: 3.5, color: '#ff0000' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    expect(migrateParams({ featureColors: withAccent }).featureColors.topAccent).toEqual({
      enabled: true,
      heightMm: 3.5,
      color: '#ff0000',
    });
    const badHeight = {
      topAccent: { enabled: true, heightMm: -4, color: '#ff0000' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    expect(migrateParams({ featureColors: badHeight }).featureColors.topAccent.heightMm).toBe(2);
  });

  it('clamps a persisted band taller than the wall height to the bin bound', () => {
    // 1 unit × 7mm/unit = 7mm wall; a stored 50mm band clamps to 7mm so it can't
    // recolor the whole bin on load.
    const tall = {
      topAccent: { enabled: true, heightMm: 50, color: '#ff0000' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    const result = migrateParams({ height: 1, heightUnitMm: 7, featureColors: tall });
    expect(result.featureColors.topAccent.heightMm).toBe(7);
  });

  it('includes the exterior-wall collar in the top-accent clamp bound', () => {
    // 1 unit × 7mm + 10mm collar = 17mm wall top; a 15mm band stays unclamped.
    const banded = {
      topAccent: { enabled: true, heightMm: 15, color: '#ff0000' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    const result = migrateParams({
      height: 1,
      heightUnitMm: 7,
      extraWallHeightMm: 10,
      featureColors: banded,
    });
    expect(result.featureColors.topAccent.heightMm).toBe(15);
  });

  // Absent means "no band". Emitting it unconditionally would shift the params
  // fingerprint of every already-published design and break the community
  // duplicate guard, which is why the key stays off until a design uses it.
  it('leaves bottomAccent absent for a design that never set one', () => {
    const legacy = {
      enabled: true,
      body: '#112233',
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    const result = migrateParams({ featureColors: legacy });
    expect('bottomAccent' in result.featureColors).toBe(false);
  });

  it('preserves a persisted bottomAccent and clamps it to the same wall bound', () => {
    const withBand = {
      enabled: true,
      bottomAccent: { enabled: true, heightMm: 3.5, color: '#0000ff' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    expect(migrateParams({ featureColors: withBand }).featureColors.bottomAccent).toEqual({
      enabled: true,
      heightMm: 3.5,
      color: '#0000ff',
    });
    const tall = {
      bottomAccent: { enabled: true, heightMm: 50, color: '#0000ff' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    const clamped = migrateParams({ height: 1, heightUnitMm: 7, featureColors: tall });
    expect(clamped.featureColors.bottomAccent?.heightMm).toBe(7);
  });

  it('counts an enabled bottomAccent as multi-color intent on a pre-`enabled` design', () => {
    const legacy = {
      bottomAccent: { enabled: true, heightMm: 2, color: '#0000ff' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    expect(migrateParams({ featureColors: legacy }).featureColors.enabled).toBe(true);
  });

  it('uses the clamped (not raw) collar for the top-accent bound', () => {
    // A persisted collar above MAX is normalized to MAX everywhere; the accent
    // bound must use that clamped value so the band can't exceed the bin's real
    // post-migration wall top.
    const banded = {
      topAccent: { enabled: true, heightMm: 5000, color: '#ff0000' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    const result = migrateParams({
      height: 1,
      heightUnitMm: 7,
      extraWallHeightMm: 99999,
      featureColors: banded,
    });
    expect(result.featureColors.topAccent.heightMm).toBe(
      7 + DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT
    );
  });

  it('rejects NaN height/heightUnitMm when computing the clamp bound', () => {
    const banded = {
      topAccent: { enabled: true, heightMm: 3, color: '#ff0000' },
    } as unknown as (typeof DEFAULT_BIN_PARAMS)['featureColors'];
    // NaN height would poison Math.max(1, NaN)=NaN and yield a NaN band; the
    // finite guard falls back to the default height so the clamp stays valid.
    const result = migrateParams({
      height: NaN,
      featureColors: banded,
    });
    expect(Number.isFinite(result.featureColors.topAccent.heightMm)).toBe(true);
    expect(result.featureColors.topAccent.heightMm).toBe(3);
  });

  it('should migrate legacy slot IDs to hex colors', () => {
    const legacy = { body: 'slot2' as const, lip: 'slot3' as const, labelTab: 'slot1' as const };
    const result = migrateParams({
      featureColors: legacy,
    });
    expect(result.featureColors.body).toBe('#3b82f6');
    expect(result.featureColors.lip).toEqual(uniformLip('#22c55e'));
    expect(result.featureColors.labelTab).toBe('#d4d8dc');
    // Legacy design had diverged colors but no `enabled` field — back-fill to true
    // so its multi-color look is preserved post-migration.
    expect(result.featureColors.enabled).toBe(true);
  });

  it('canonicalizes mismatched lip corners to frontLeft on load (bug #3)', () => {
    // The per-corner lip editor was rolled back to a single picker that
    // mirrors hex into all four slots. Designs saved while the per-corner
    // editor was live can land with mismatched corners — the picker shows
    // frontLeft but the 3D preview and 3MF exporter both classify lip
    // triangles per quadrant and honor the mismatch, producing slicer
    // output that doesn't match what the picker displays. Canonicalize
    // to frontLeft on load.
    const mismatched = {
      enabled: true,
      body: '#222222',
      lip: {
        frontLeft: '#ff00ff',
        frontRight: '#00ff00',
        backRight: '#0000ff',
        backLeft: '#ffff00',
      },
      labelTab: '#222222',
    };
    const result = migrateParams({ featureColors: mismatched });
    // Legacy 4-corner object canonicalizes to a uniform 1×1 grid on frontLeft.
    expect(result.featureColors.lip).toEqual(uniformLip('#ff00ff'));
  });

  it('migrates a matching legacy 4-corner lip to a uniform grid', () => {
    const matched = {
      enabled: true,
      body: '#222222',
      lip: {
        frontLeft: '#ff0000',
        frontRight: '#ff0000',
        backRight: '#ff0000',
        backLeft: '#ff0000',
      },
    };
    const result = migrateParams({ featureColors: matched });
    expect(result.featureColors.lip).toEqual(uniformLip('#ff0000'));
  });

  it('expands the legacy single-color lip string into a uniform grid', () => {
    // Pre-corner-lip designs stored `lip` as a single hex string. The whole
    // grid inherits that value so existing designs render unchanged.
    const legacy = { body: '#222', lip: '#ff0000', labelTab: '#0f0' };
    const result = migrateParams({ featureColors: legacy });
    expect(result.featureColors.lip).toEqual(uniformLip('#ff0000'));
    expect(result.featureColors.enabled).toBe(true);
  });

  it('passes a new grid lip through migration and backfills missing cells', () => {
    const grid = {
      enabled: true,
      body: '#000000',
      lip: { corners: 4, bands: 2, cells: { 'lip:backRight:1': '#abcdef' } },
    };
    const result = migrateParams({ featureColors: grid });
    expect(result.featureColors.lip.corners).toBe(4);
    expect(result.featureColors.lip.bands).toBe(2);
    expect(result.featureColors.lip.cells['lip:backRight:1']).toBe('#abcdef');
    // Unspecified cells backfill from body.
    expect(result.featureColors.lip.cells['lip:frontLeft:0']).toBe('#000000');
  });

  it('preserves explicit enabled:false even when colors are diverged', () => {
    // raw.enabled ?? hasCustomColor — when the user explicitly chose false,
    // that wins over the auto-derive, so toggling off doesn't bounce back to
    // true just because their saved colors still diverge.
    const explicitOff = {
      enabled: false,
      body: '#222',
      lip: { frontLeft: '#f00', frontRight: '#f00', backRight: '#f00', backLeft: '#f00' },
      labelTab: '#0f0',
      base: '#222',
      scoop: '#222',
      dividers: '#222',
    };
    const result = migrateParams({ featureColors: explicitOff });
    expect(result.featureColors.enabled).toBe(false);
  });

  it('should preserve hex featureColors through double migration', () => {
    const hex = {
      enabled: true,
      body: '#ef4444',
      lip: uniformLip('#3b82f6'),
      labelTab: '#22c55e',
      base: '#ef4444',
      scoop: '#ef4444',
      dividers: '#ef4444',
      // Text zone was added in v4.109. Old payloads default to inheriting the
      // label-tab color so single-color users see no shift on migrate.
      text: '#22c55e',
      lid: '#22c55e',
    };
    const firstPass = migrateParams({ featureColors: hex });
    const secondPass = migrateParams(firstPass);
    // Idempotent: a grid lip passes through unchanged on re-migration.
    expect(secondPass.featureColors).toEqual(firstPass.featureColors);
    expect(secondPass.featureColors.lip).toEqual(uniformLip('#3b82f6'));
  });

  it('inherits body for missing zones and auto-enables when body was customized', () => {
    // Pre-`enabled` design: only `body` is explicitly set, but it's a non-default
    // color — the user could only have set this via the old Labs multi-color
    // section, so honor their intent and auto-enable.
    const partial = { body: '#3b82f6' } as unknown as typeof DEFAULT_BIN_PARAMS.featureColors;
    const result = migrateParams({ featureColors: partial });
    expect(result.featureColors.body).toBe('#3b82f6');
    // Lip cells with no input → inherit body color (no surprise visual change).
    expect(result.featureColors.lip).toEqual(uniformLip('#3b82f6'));
    // New zones similarly inherit body so older designs match what they showed before.
    expect(result.featureColors.base).toBe('#3b82f6');
    expect(result.featureColors.scoop).toBe('#3b82f6');
    expect(result.featureColors.dividers).toBe('#3b82f6');
    expect(result.featureColors.labelTab).toBe('#3b82f6');
    // Body diverges from the default → auto-enable so their body color renders.
    expect(result.featureColors.enabled).toBe(true);
  });

  it('does not auto-enable when every zone matches the historical default color', () => {
    // Legacy design that was never customized — pre-`enabled` semantics treated
    // this as single-color, and the new opt-in toggle should reflect that.
    const allDefault = {
      body: '#d4d8dc',
      lip: {
        frontLeft: '#d4d8dc',
        frontRight: '#d4d8dc',
        backRight: '#d4d8dc',
        backLeft: '#d4d8dc',
      },
      labelTab: '#d4d8dc',
      base: '#d4d8dc',
      scoop: '#d4d8dc',
      dividers: '#d4d8dc',
    } as unknown as typeof DEFAULT_BIN_PARAMS.featureColors;
    const result = migrateParams({ featureColors: allDefault });
    expect(result.featureColors.enabled).toBe(false);
  });

  it('backfills lid with defaults for designs saved before lid feature existed', () => {
    const result = migrateParams({ width: 2, depth: 2, height: 3 });
    // Every field takes its default EXCEPT the interior relief, which
    // is off for anything that predates it. Moot here — the design has no lid
    // — but the rule has to hold uniformly or it would depend on load order.
    expect(result.lid).toEqual({ ...DEFAULT_BIN_PARAMS.lid, relieveInterior: false });
    expect(result.lid.enabled).toBe(false);
  });

  it('preserves stored lid config and fills missing fields from defaults', () => {
    const result = migrateParams({
      lid: { enabled: true, magnetHoles: true } as any,
    });
    expect(result.lid.enabled).toBe(true);
    expect(result.lid.magnetHoles).toBe(true);
    // Unspecified fields fall back to DEFAULT_LID_CONFIG
    expect(result.lid.stackableTop).toBe(DEFAULT_BIN_PARAMS.lid.stackableTop);
  });

  it('strips legacy `fit`, `wallThickness`, `topThickness` from old saved designs', () => {
    // These three fields were removed from LidConfig — designs saved
    // before that point still carry them, and re-spreading would put
    // unknown properties back onto the typed config.
    const result = migrateParams({
      lid: {
        enabled: true,
        stackableTop: true,
        fit: 'tight',
        wallThickness: 1.6,
        topThickness: 1.6,
      } as any,
    });
    expect(result.lid.enabled).toBe(true);
    expect(result.lid.stackableTop).toBe(true);
    expect((result.lid as any).fit).toBeUndefined();
    expect((result.lid as any).wallThickness).toBeUndefined();
    expect((result.lid as any).topThickness).toBeUndefined();
  });

  it('backfills stackLipOnly off so pre-#2930 designs keep the full grid', () => {
    const result = migrateParams({ lid: { enabled: true, stackableTop: true } as any });
    expect(result.lid.stackLipOnly).toBe(false);
  });

  it('passes through fully-specified lid config', () => {
    const lid = {
      enabled: true,
      attachment: 'magnetic' as const,
      stackableTop: true,
      stackLipOnly: true,
      magnetHoles: true,
      separateStackPlate: true,
      clickRails: { front: false, back: true, left: true, right: false },
      clickRailCoverage: 75,
      extraHeightMm: 25,
      topThicknessMm: 2,
      retentionMagnet: { diameter: 8, depth: 3, edgeMagnets: 2 },
      tray: { enabled: true, depthMm: 5, wallMm: 3 },
      grip: {
        mode: 'scallop' as const,
        sides: { front: true, back: true, left: false, right: false },
        coverage: 40,
        heightMm: 2.4,
        binDip: true,
      },
      // Explicitly stored, which is what a design created holds.
      relieveInterior: true,
      slide: {
        placement: 'flush' as const,
        entrySide: 'left' as const,
        clearanceMm: 0.35,
        pull: 'tab' as const,
        detent: false,
      },
    } as const;
    const result = migrateParams({ lid });
    expect(result.lid).toEqual(lid);
  });

  it('leaves the interior relief off for a design that predates it', () => {
    // The whole point of the flag: a published bin must regenerate with the
    // geometry it was published with, so an absent field means off even though
    // DEFAULT_LID_CONFIG has it on for new designs.
    // Cast because the field is required on the CURRENT type and this models a
    // design persisted before it existed, which is exactly what migration is for.
    const { relieveInterior: _absent, ...withoutFlag } = DEFAULT_BIN_PARAMS.lid;
    expect(migrateParams({ lid: withoutFlag as LidConfig }).lid.relieveInterior).toBe(false);
    expect(DEFAULT_BIN_PARAMS.lid.relieveInterior).toBe(true);
  });

  it('keeps fill only when true, so off never reaches the fingerprint', () => {
    const lid = (fill: unknown) =>
      migrateParams({ lid: { ...DEFAULT_BIN_PARAMS.lid, fill } as never }).lid;
    expect(lid(true).fill).toBe(true);
    expect(JSON.stringify(lid(false))).not.toContain('fill');
    expect(JSON.stringify(lid(undefined))).not.toContain('fill');
  });

  it.each([
    ['widens a hole at the old tight default', { diameter: 6 }, { diameter: 6.5, clearance: 0.5 }],
    ['keeps a tight hole that someone chose', { diameter: 6, clearance: 0 }, undefined],
    ['keeps every other size', { diameter: 6.45 }, undefined],
  ])('%s, in a lid and in a nesting base', (_name, stored, expected) => {
    const magnet = { ...stored, depth: 3, edgeMagnets: 1 };
    const { lid, base } = migrateParams({
      lid: { enabled: true, attachment: 'magnetic', retentionMagnet: magnet },
      base: { style: 'lid', trayBottom: { retentionMagnet: magnet } },
    } as never);
    const wanted = { ...magnet, ...expected };
    expect(lid.retentionMagnet).toEqual(wanted);
    expect(base.trayBottom?.retentionMagnet).toEqual(wanted);
  });

  it('clamps the clearance of the base magnets, and keeps an absent one absent', () => {
    const clearanceOf = (base: object): number | undefined =>
      migrateParams({ base } as never).base.magnetClearance;
    expect(clearanceOf({ magnetClearance: 2 })).toBe(1);
    expect(clearanceOf({ magnetClearance: 0.35 })).toBe(0.35);
    expect('magnetClearance' in migrateParams({}).base).toBe(false);
  });

  it('keeps a foot wall inside its range, and adds none to a design without one', () => {
    const underside = { lightweight: true, lightweightMode: 'underside' };
    const wallOf = (footWallThickness: unknown): number | undefined =>
      migrateParams({ base: { ...underside, footWallThickness } } as never).base.footWallThickness;
    expect(wallOf(1.2)).toBe(1.2);
    expect(wallOf(1.3)).toBe(1.3);
    expect(wallOf(0.4)).toBe(0.4);
    expect(wallOf(0.3)).toBe(0.4);
    expect(wallOf(5)).toBe(3);
    expect(wallOf('thick')).toBe(3);
    for (const base of [
      underside,
      { lightweight: true, footWallThickness: 1.2 },
      { ...underside, lightweightMode: 'interior', footWallThickness: 1.2 },
    ]) {
      expect(migrateParams({ base } as never).base).not.toHaveProperty('footWallThickness');
    }
  });

  it('derives attachment from legacy rails and backfills magnet/tray defaults', () => {
    // Legacy lid predating the attachment field, with rails on → clickRails.
    const withRails = migrateParams({
      lid: { enabled: true, clickRails: { front: true, back: true, left: true, right: true } },
    } as never);
    expect(withRails.lid.attachment).toBe('clickRails');
    expect(withRails.lid.retentionMagnet).toEqual({
      diameter: 6.5,
      clearance: 0.5,
      depth: 2,
      edgeMagnets: 0,
    });
    expect(withRails.lid.tray).toEqual({ enabled: false, depthMm: 4, wallMm: 2 });

    // Legacy lid with all rails off → friction.
    const noRails = migrateParams({
      lid: { enabled: true, clickRails: { front: false, back: false, left: false, right: false } },
    } as never);
    expect(noRails.lid.attachment).toBe('friction');
  });

  it('keeps two-decimal magnet diameters on the base, the lid and the tray bottom', () => {
    const saved: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        magnetDiameter: 6.45,
        trayBottom: {
          ...DEFAULT_TRAY_BOTTOM,
          retentionMagnet: { ...DEFAULT_TRAY_BOTTOM.retentionMagnet, diameter: 6.45 },
        },
      },
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        retentionMagnet: { ...DEFAULT_BIN_PARAMS.lid.retentionMagnet, diameter: 6.45 },
      },
    };
    const result = migrateParams(JSON.parse(JSON.stringify(saved)) as BinParams);
    expect(result.base.magnetDiameter).toBe(6.45);
    expect(result.base.trayBottom?.retentionMagnet.diameter).toBe(6.45);
    expect(result.lid.retentionMagnet.diameter).toBe(6.45);
  });

  it('clamps out-of-range retention magnet and tray dimensions', () => {
    const result = migrateParams({
      lid: {
        enabled: true,
        attachment: 'magnetic' as const,
        retentionMagnet: { diameter: 999, depth: -5, edgeMagnets: 99 },
        tray: { enabled: true, depthMm: 999, wallMm: 0 },
      },
    } as never);
    expect(result.lid.retentionMagnet.diameter).toBe(15); // max
    expect(result.lid.retentionMagnet.depth).toBe(1); // min
    expect(result.lid.retentionMagnet.edgeMagnets).toBe(3); // max
    expect(result.lid.tray.depthMm).toBe(30); // max
    expect(result.lid.tray.wallMm).toBe(1); // min
  });

  it('reads a grip height of auto for a design saved before the knob existed', () => {
    const result = migrateParams({
      lid: { enabled: true, grip: { mode: 'scallop', coverage: 50 } } as never,
    });
    // `null` is auto, the mode's own request, so the lid regenerates exactly
    // as it did before the field existed.
    expect(result.lid.grip.heightMm).toBeNull();
  });

  it('clamps a stored grip height and rejects a non-numeric one', () => {
    expect(
      migrateParams({ lid: { grip: { mode: 'scallop', heightMm: 999 } } as never }).lid.grip
        .heightMm
    ).toBe(10);
    expect(
      migrateParams({ lid: { grip: { mode: 'scallop', heightMm: 0 } } as never }).lid.grip.heightMm
    ).toBe(0.8);
    expect(
      migrateParams({ lid: { grip: { mode: 'scallop', heightMm: 'tall' } } as never }).lid.grip
        .heightMm
    ).toBeNull();
  });

  it('backfills separateStackPlate=false for legacy lid configs missing the field', () => {
    const result = migrateParams({
      lid: { enabled: true, stackableTop: true } as any,
    });
    expect(result.lid.separateStackPlate).toBe(false);
  });

  it('defaults extraHeightMm=0 for legacy lid configs missing the field', () => {
    const result = migrateParams({
      lid: { enabled: true, stackableTop: true } as any,
    });
    expect(result.lid.extraHeightMm).toBe(0);
  });

  it('clamps an out-of-range extraHeightMm into the valid range', () => {
    expect(migrateParams({ lid: { extraHeightMm: 999 } as any }).lid.extraHeightMm).toBe(100);
    expect(migrateParams({ lid: { extraHeightMm: -50 } as any }).lid.extraHeightMm).toBe(0);
    // Non-numeric / corrupt values fall back to the default.
    expect(migrateParams({ lid: { extraHeightMm: 'tall' } as any }).lid.extraHeightMm).toBe(0);
  });

  it('re-derives a units-sized lid height on load, over a stale millimetre value', () => {
    const result = migrateParams({
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: true, heightUnits: 2 },
    });
    expect(result.lid.heightUnits).toBe(2);
    expect(lidTopAboveRimMm(result)).toBeCloseTo(2 * result.heightUnitMm, 6);
  });

  it('keeps lid height units whole and in bounds, and drops corrupt ones', () => {
    const units = (heightUnits: unknown): number | undefined =>
      migrateParams({
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, heightUnits } as unknown as LidConfig,
      }).lid.heightUnits;
    expect(units(2.4)).toBe(2);
    expect(units(-3)).toBe(1);
    expect(units(999)).toBe(50);
    expect(units('tall')).toBeUndefined();
    expect(units(undefined)).toBeUndefined();
  });

  it('defaults topThicknessMm to the 0.8mm baseline for legacy lid configs', () => {
    const result = migrateParams({
      lid: { enabled: true, stackableTop: true } as any,
    });
    expect(result.lid.topThicknessMm).toBe(0.8);
  });

  // A legacy design carries a `topThickness` field that the migration strips.
  // It must NOT be read as the new `topThicknessMm` knob — the two never
  // meant the same thing, and 1.2 would silently thicken every old lid.
  it('does not adopt the stripped legacy topThickness as the new knob', () => {
    const result = migrateParams({
      lid: { enabled: true, topThickness: 1.2, wallThickness: 1.2, fit: 'standard' } as any,
    });
    expect(result.lid.topThicknessMm).toBe(0.8);
    expect('topThickness' in result.lid).toBe(false);
  });

  it('clamps an out-of-range topThicknessMm into the valid range', () => {
    expect(migrateParams({ lid: { topThicknessMm: 99 } as any }).lid.topThicknessMm).toBe(
      LID_TOP_THICKNESS_MAX_MM
    );
    expect(migrateParams({ lid: { topThicknessMm: 0.1 } as any }).lid.topThicknessMm).toBe(0.8);
    expect(migrateParams({ lid: { topThicknessMm: 'thick' } as any }).lid.topThicknessMm).toBe(0.8);
  });

  it('backfills clickRails (object) for legacy lid configs missing the field', () => {
    const result = migrateParams({
      lid: {
        enabled: true,
        fit: 'standard',
        stackableTop: false,
        magnetHoles: false,
        wallThickness: 1.2,
        topThickness: 1.2,
        clickRailCoverage: 50,
        // clickRails missing — pre-feature designs were always built
        // with rails, so the backfill restores all four sides on.
      } as unknown as BinParams['lid'],
    });
    expect(result.lid.clickRails).toEqual({
      front: true,
      back: true,
      left: true,
      right: true,
    });
  });

  it('migrates legacy clickRails: true to all four sides on', () => {
    const result = migrateParams({
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        clickRails: true as unknown as BinParams['lid']['clickRails'],
      },
    });
    expect(result.lid.clickRails).toEqual({
      front: true,
      back: true,
      left: true,
      right: true,
    });
  });

  it('migrates legacy clickRails: false to all four sides off (friction-fit)', () => {
    const result = migrateParams({
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        clickRails: false as unknown as BinParams['lid']['clickRails'],
      },
    });
    expect(result.lid.clickRails).toEqual({
      front: false,
      back: false,
      left: false,
      right: false,
    });
  });

  it('backfills missing per-side flags from defaults when clickRails is a partial object', () => {
    const result = migrateParams({
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        // Only `front` set; the other three should fall back to default (true).
        clickRails: { front: false } as unknown as BinParams['lid']['clickRails'],
      },
    });
    expect(result.lid.clickRails).toEqual({
      front: false,
      back: true,
      left: true,
      right: true,
    });
  });

  it('keeps every previously-shippable coverage as an exact stop', () => {
    // The stop list went from 50/75/100 to 5% steps. Because
    // `migrateClickRailCoverage` snaps to the NEAREST option, dropping a value
    // that designs were saved with would silently re-render them at a
    // different coverage: a changed printed part with no notice. 75 is the
    // one at risk, and it is why the step is 5 and not the requested 10.
    for (const coverage of [50, 75, 100]) {
      const result = migrateParams({
        lid: { ...DEFAULT_BIN_PARAMS.lid, clickRailCoverage: coverage },
      });
      expect(result.lid.clickRailCoverage).toBe(coverage);
    }
  });

  it('snaps an off-stop coverage to the nearest supported one', () => {
    const result = migrateParams({
      lid: { ...DEFAULT_BIN_PARAMS.lid, clickRailCoverage: 73 },
    });
    expect(result.lid.clickRailCoverage).toBe(75);
  });

  it('leaves a socket-mode tab width exactly as stored', () => {
    // `migrateParams` runs on EVERY load, so it cannot "normalise once". It
    // also cannot tell a width the user deliberately set in socket mode
    // from one left over in storage from a stint in text mode, so it
    // must not touch either; resetting would wipe the new control's value
    // every time the design reopened.
    // Both non-default (the default is 100), so neither iteration can pass by
    // the merge-over-defaults spread happening to land on the right value.
    for (const width of [40, 65]) {
      const result = migrateParams({
        label: { ...DEFAULT_BIN_PARAMS.label, mode: 'socket', width },
      });
      expect(result.label.width).toBe(width);
    }
  });

  it('leaves a text-mode tab width alone', () => {
    const result = migrateParams({
      label: { ...DEFAULT_BIN_PARAMS.label, mode: 'text', width: 40 },
    });
    expect(result.label.width).toBe(40);
  });

  it('backfills clickRailCoverage from defaults for legacy lid configs missing the field', () => {
    const result = migrateParams({
      lid: {
        enabled: true,
        fit: 'standard',
        stackableTop: true,
        magnetHoles: false,
        wallThickness: 1.2,
        topThickness: 1.2,
        // clickRailCoverage missing — should fall back to whatever
        // DEFAULT_LID_CONFIG ships, NOT a hard-coded value, since the
        // first-enable default has shifted over time (started at 100%
        // edge-to-edge, then moved to 50% for filament economy).
      } as unknown as BinParams['lid'],
    });
    expect(result.lid.clickRailCoverage).toBe(DEFAULT_BIN_PARAMS.lid.clickRailCoverage);
  });

  describe('cutout scoop migration', () => {
    const makeCutout = (overrides: Record<string, unknown> = {}): unknown => ({
      id: 'c1',
      shape: 'rectangle',
      x: 0,
      y: 0,
      width: 20,
      depth: 20,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      ...overrides,
    });

    it('copies legacy scoopRadius into both axis fields', () => {
      const result = migrateParams({
        cutouts: [makeCutout({ scoopRadius: 4 })] as BinParams['cutouts'],
      });
      const c = result.cutouts[0];
      expect(c.scoopRadiusW).toBe(4);
      expect(c.scoopRadiusD).toBe(4);
      // Legacy field should be stripped after migration
      expect('scoopRadius' in c).toBe(false);
    });

    it('preserves split fields when both are already set', () => {
      const result = migrateParams({
        cutouts: [makeCutout({ scoopRadiusW: 6, scoopRadiusD: 2 })] as BinParams['cutouts'],
      });
      expect(result.cutouts[0].scoopRadiusW).toBe(6);
      expect(result.cutouts[0].scoopRadiusD).toBe(2);
    });

    it('ignores legacy scoopRadius when split fields are already set', () => {
      const result = migrateParams({
        cutouts: [
          makeCutout({ scoopRadius: 10, scoopRadiusW: 3, scoopRadiusD: 5 }),
        ] as BinParams['cutouts'],
      });
      expect(result.cutouts[0].scoopRadiusW).toBe(3);
      expect(result.cutouts[0].scoopRadiusD).toBe(5);
    });

    it('is idempotent — re-migrating a migrated cutout is a no-op', () => {
      const once = migrateParams({
        cutouts: [makeCutout({ scoopRadius: 4 })] as BinParams['cutouts'],
      });
      const twice = migrateParams({ cutouts: once.cutouts });
      expect(twice.cutouts[0]).toEqual(once.cutouts[0]);
    });

    it('leaves cutouts without scoop fields untouched', () => {
      const result = migrateParams({
        cutouts: [makeCutout()] as BinParams['cutouts'],
      });
      expect(result.cutouts[0].scoopRadiusW).toBeUndefined();
      expect(result.cutouts[0].scoopRadiusD).toBeUndefined();
    });
  });

  describe('cutout knife handle migration', () => {
    const makeKnifeSlot = (knife: Record<string, unknown>): unknown => ({
      id: 'k1',
      shape: 'knifeSlot',
      x: 0,
      y: 0,
      width: 215,
      depth: 3.8,
      cutDepth: 51,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      knife,
    });

    it('splits a legacy round handle diameter into width and height', () => {
      const result = migrateParams({
        cutouts: [
          makeKnifeSlot({
            bladeLengthMm: 205,
            heelHeightMm: 47,
            spineThicknessMm: 2.3,
            handleDiameterMm: 23,
            openEnd: 'end',
          }),
        ] as BinParams['cutouts'],
      });
      const knife = result.cutouts[0].knife;
      expect(knife?.handleWidthMm).toBe(23);
      expect(knife?.handleHeightMm).toBe(23);
      expect(knife && 'handleDiameterMm' in knife).toBe(false);
    });

    it('lifts bare wall names into specs, canonicalizes them, and drops an empty or unknown set', () => {
      const rect = (openSides: unknown) =>
        ({
          id: 'r',
          shape: 'rectangle',
          x: 0,
          y: 0,
          width: 10,
          depth: 10,
          cutDepth: 5,
          rotation: 0,
          cornerRadius: 0,
          label: '',
          groupId: null,
          openSides,
        }) as unknown as BinParams['cutouts'][number];
      expect(
        migrateParams({ cutouts: [rect(['right', 'front', 'right', 'up'])] }).cutouts[0].openSides
      ).toEqual([{ side: 'front' }, { side: 'right' }]);
      expect(
        migrateParams({
          cutouts: [
            rect([
              { side: 'left', widthMm: 6, tunnel: true },
              { side: 'left', widthMm: 0 },
            ]),
          ],
        }).cutouts[0].openSides
      ).toEqual([{ side: 'left', widthMm: 6, tunnel: true }]);
      expect('openSides' in migrateParams({ cutouts: [rect([])] }).cutouts[0]).toBe(false);
      expect('openSides' in migrateParams({ cutouts: [rect('right')] }).cutouts[0]).toBe(false);
    });

    describe('depth modes', () => {
      const pocket = (fields: Record<string, unknown>) =>
        ({
          id: 'p',
          shape: 'rectangle',
          x: 0,
          y: 0,
          width: 10,
          depth: 10,
          cutDepth: 5,
          rotation: 0,
          cornerRadius: 0,
          label: '',
          groupId: null,
          ...fields,
        }) as unknown as BinParams['cutouts'][number];

      // The default bin: 3u on a 4.75mm socket, 15.55mm of fill under its lip.
      it('re-derives a stored depth from its mode on load', () => {
        const [floored, through] = migrateParams({
          cutouts: [
            pocket({ depthMode: 'floor', floorMm: 8, cutDepth: 2 }),
            pocket({ id: 'q', depthMode: 'through', cutDepth: 2 }),
          ],
        }).cutouts;
        expect([floored.cutDepth, through.cutDepth]).toEqual([12.3, 15.55]);
      });

      it('reads an unknown mode as a fixed depth, floor and all', () => {
        const [unknown] = migrateParams({
          cutouts: [pocket({ depthMode: 'deep', floorMm: 8 })],
        }).cutouts;
        expect('depthMode' in unknown).toBe(false);
        expect('floorMm' in unknown).toBe(false);
        expect(unknown.cutDepth).toBe(5);
      });

      // 3u on a 4.75mm socket: the default floor is 0.6mm over the socket, so
      // the pocket takes 14.95mm of the 15.55mm of fill.
      it('falls back to the default floor when the stored one is broken', () => {
        const [badFloor] = migrateParams({
          cutouts: [pocket({ depthMode: 'floor', floorMm: -3 })],
        }).cutouts;
        expect(badFloor.depthMode).toBe('floor');
        expect('floorMm' in badFloor).toBe(false);
        expect(badFloor.cutDepth).toBe(14.95);
      });

      it('drops an entry edge shape the generator does not know', () => {
        const [unknown, round] = migrateParams({
          cutouts: [pocket({ entryProfile: 'ogee' }), pocket({ id: 'q', entryProfile: 'round' })],
        }).cutouts;
        expect('entryProfile' in unknown).toBe(false);
        expect(round.entryProfile).toBe('round');
      });

      it('keeps a finger cut only on a slot or round with a known bottom', () => {
        const [slot, round, rect, unknown, broken] = migrateParams({
          cutouts: [
            pocket({ shape: 'slot', finger: { bottom: 'curved' } }),
            pocket({ id: 'q', shape: 'circle', finger: { bottom: 'flat' } }),
            pocket({ id: 'r', finger: { bottom: 'curved' } }),
            pocket({ id: 's', shape: 'slot', finger: { bottom: 'pointed' } }),
            pocket({ id: 't', shape: 'slot', finger: null }),
          ],
        }).cutouts;
        expect(slot.finger).toEqual({ bottom: 'curved' });
        expect(round.finger).toEqual({ bottom: 'flat' });
        for (const dropped of [rect, unknown, broken]) expect('finger' in dropped).toBe(false);
      });

      it('keeps a cradle only on a rectangle, with square corners', () => {
        const [cradle, round, off, plain] = migrateParams({
          cutouts: [
            pocket({ cradle: true, cornerRadius: 4 }),
            pocket({ id: 'q', shape: 'circle', cradle: true }),
            pocket({ id: 'r', cradle: false }),
            pocket({ id: 's', cornerRadius: 4 }),
          ],
        }).cutouts;
        expect(cradle.cradle).toBe(true);
        expect(cradle.cornerRadius).toBe(0);
        for (const dropped of [round, off]) expect('cradle' in dropped).toBe(false);
        expect(plain.cornerRadius).toBe(4);
      });

      it('keeps islands only on a path, rebuilt from real points', () => {
        const at = (x: number, y: number) => ({
          x,
          y,
          handleIn: null,
          handleOut: null,
          symmetric: false,
        });
        const ring = [at(2, 2), at(4, 2), at(4, 4)];
        const [clean, messy, onRect, empty] = migrateParams({
          cutouts: [
            pocket({ shape: 'path', path: [at(0, 0), at(9, 0), at(9, 9)], holes: [ring] }),
            pocket({
              id: 'q',
              shape: 'path',
              path: [at(0, 0), at(9, 0), at(9, 9)],
              holes: [
                [{ x: 1, y: 1 }, at(3, 1), { ...at(3, 3), handleIn: { dx: 'a' } }, { y: 1 }],
                [at(1, 1)],
                'not a ring',
              ],
            }),
            pocket({ id: 'r', holes: [ring] }),
            pocket({ id: 's', shape: 'path', path: [at(0, 0), at(9, 0), at(9, 9)], holes: [] }),
          ],
        }).cutouts;
        expect(clean.holes).toEqual([ring]);
        // A bad point is dropped, a bad handle cleared, a ring under two points dropped.
        expect(messy.holes).toEqual([[at(1, 1), at(3, 1), at(3, 3)]]);
        for (const dropped of [onRect, empty]) expect('holes' in dropped).toBe(false);
      });

      it('keeps a whole split by reference and drops a broken one', () => {
        const line = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 6 };
        const kept = pocket({ split: line });
        const [same, noPoint, noDepth, farOff, junk] = migrateParams({
          cutouts: [
            kept,
            pocket({ id: 'q', split: { ...line, b: { x: 0 } } }),
            pocket({ id: 'r', split: { ...line, cutDepth: 0 } }),
            pocket({ id: 's', split: { ...line, a: { x: 0, y: -5000 } } }),
            pocket({ id: 't', split: 'line' }),
          ],
        }).cutouts;
        expect(same.split).toBe(kept.split);
        for (const dropped of [noPoint, noDepth, farOff, junk]) {
          expect('split' in dropped).toBe(false);
        }
      });

      it('keeps side B deeper than any fixed ceiling', () => {
        const deep = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 398 };
        expect(migrateParams({ cutouts: [pocket({ split: deep })] }).cutouts[0].split).toEqual(
          deep
        );
      });

      it('reads a split with an unknown side B mode as a fixed depth', () => {
        const line = { a: { x: 0, y: -10, z: 1 }, b: { x: 0, y: 10 }, cutDepth: 6 };
        const [through, badFloor, floor] = migrateParams({
          cutouts: [
            pocket({ split: { ...line, depthMode: 'through', floorMm: 2 } }),
            pocket({ id: 'q', split: { ...line, depthMode: 'floor', floorMm: -1 } }),
            pocket({ id: 'r', split: { ...line, depthMode: 'floor', floorMm: 2, extra: true } }),
          ],
        }).cutouts;
        const clean = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 6 };
        expect(through.split).toEqual(clean);
        const { cutDepth: _bad, ...badRest } = badFloor.split ?? clean;
        expect(badRest).toEqual({ a: clean.a, b: clean.b, depthMode: 'floor' });
        const { cutDepth: _floor, ...floorRest } = floor.split ?? clean;
        expect(floorRest).toEqual({ a: clean.a, b: clean.b, depthMode: 'floor', floorMm: 2 });
      });

      it('leaves a cutout without a mode exactly as stored', () => {
        const stored = pocket({});
        expect(migrateParams({ cutouts: [stored] }).cutouts[0]).toEqual(stored);
      });
    });

    it('leaves a knife already carrying width and height untouched', () => {
      const knife = {
        bladeLengthMm: 205,
        heelHeightMm: 47,
        spineThicknessMm: 2.3,
        handleWidthMm: 34,
        handleHeightMm: 26,
        openEnd: 'end',
      };
      const result = migrateParams({
        cutouts: [makeKnifeSlot(knife)] as BinParams['cutouts'],
      });
      expect(result.cutouts[0].knife).toEqual(knife);
    });
  });

  describe('sliding tray migration', () => {
    it('backfills the whole config for designs predating the feature', () => {
      const result = migrateParams({});
      expect(result.slide).toEqual(DEFAULT_SLIDE_CONFIG);
    });

    it('completes a partially-stored config from the default', () => {
      // A design saved mid-feature carries some fields and not others; the
      // generator must never see a half-formed config.
      const result = migrateParams({
        slide: { enabled: true, trayWidthUnits: 2 } as BinParams['slide'],
      });
      expect(result.slide.enabled).toBe(true);
      expect(result.slide.trayWidthUnits).toBe(2);
      expect(result.slide.clearanceMm).toBe(DEFAULT_SLIDE_CONFIG.clearanceMm);
      expect(result.slide.railMount).toBe(DEFAULT_SLIDE_CONFIG.railMount);
    });

    it('coerces an unknown railMount back to the default', () => {
      const result = migrateParams({
        slide: { railMount: 'sideways' } as unknown as BinParams['slide'],
      });
      expect(result.slide.railMount).toBe(DEFAULT_SLIDE_CONFIG.railMount);
    });

    it('is idempotent', () => {
      const once = migrateParams({ slide: { enabled: true } as BinParams['slide'] });
      expect(migrateParams({ slide: once.slide }).slide).toEqual(once.slide);
    });
  });
});

describe('migrateParams - compartment texts', () => {
  const withTexts = (compartmentTexts: unknown) =>
    migrateParams({
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 3,
        rows: 1,
        cells: [0, 1, 2],
        compartmentTexts,
      } as BinParams['compartments'],
    }).compartments.compartmentTexts;

  it('gives a compartment with a null text an empty text, as the sync store takes only texts', () => {
    expect(withTexts(['M3', null, 'M5'])).toEqual(['M3', '', 'M5']);
    expect(withTexts(['M3', 7, { text: 'M5' }])).toEqual(['M3', '', '']);
  });

  it('keeps a list of texts as it is, with its empty entries', () => {
    expect(withTexts(['', 'M5', ''])).toEqual(['', 'M5', '']);
  });

  it('drops a value that is no list', () => {
    expect(withTexts('M3')).toBeUndefined();
    expect(withTexts(undefined)).toBeUndefined();
  });
});

describe('migrateParams - bento merged leftover (#3748)', () => {
  const compartments = (extra: Record<string, unknown>) => ({
    ...DEFAULT_BIN_PARAMS.compartments,
    cols: 2,
    rows: 2,
    cells: [0, 1, 1, 1],
    ...extra,
  });

  it('keeps the markers in merged mode', () => {
    const result = migrateParams({
      compartments: compartments({ mergeBackground: true, backgroundIds: [1] }),
    });
    expect(result.compartments.mergeBackground).toBe(true);
    expect(result.compartments.backgroundIds).toEqual([1]);
  });

  it('drops markers left behind without the mode', () => {
    // Otherwise compartment 1 reads as background with the mode off, and the
    // dock loses a compartment the user drew.
    const result = migrateParams({ compartments: compartments({ backgroundIds: [1] }) });
    expect(result.compartments.backgroundIds).toBeUndefined();
    expect(result.compartments.mergeBackground).toBeUndefined();
  });

  it('drops markers for compartments that no longer exist', () => {
    const result = migrateParams({
      compartments: compartments({ mergeBackground: true, backgroundIds: [1, 9] }),
    });
    expect(result.compartments.backgroundIds).toEqual([1]);
  });

  it('keeps a stash entry footprint mask through a load', () => {
    const result = migrateParams({
      compartments: compartments({ stash: [{ w: 2, h: 2, cells: [true, true, true, false] }] }),
    });
    expect(result.compartments.stash).toEqual([{ w: 2, h: 2, cells: [true, true, true, false] }]);
  });

  it('drops a mask the server would reject, leaving the rectangle it means', () => {
    const wrongLength = migrateParams({
      compartments: compartments({ stash: [{ w: 2, h: 2, cells: [true, false] }] }),
    });
    expect(wrongLength.compartments.stash).toEqual([{ w: 2, h: 2 }]);

    const allFilled = migrateParams({
      compartments: compartments({ stash: [{ w: 2, h: 1, cells: [true, true] }] }),
    });
    expect(allFilled.compartments.stash).toEqual([{ w: 2, h: 1 }]);

    const empty = migrateParams({
      compartments: compartments({ stash: [{ w: 2, h: 1, cells: [false, false] }] }),
    });
    expect(empty.compartments.stash).toEqual([{ w: 2, h: 1 }]);

    const notBooleans = migrateParams({
      compartments: compartments({ stash: [{ w: 2, h: 1, cells: [1, 0] }] }),
    });
    expect(notBooleans.compartments.stash).toEqual([{ w: 2, h: 1 }]);

    // Two islands under one id would place as two pockets sharing a label, and
    // `drawFootprint` refuses them, so the entry degrades to its bounding box.
    const twoIslands = migrateParams({
      compartments: compartments({
        stash: [{ w: 2, h: 2, cells: [true, false, false, true] }],
      }),
    });
    expect(twoIslands.compartments.stash).toEqual([{ w: 2, h: 2 }]);

    const lShape = migrateParams({
      compartments: compartments({
        stash: [{ w: 2, h: 2, cells: [true, true, true, false] }],
      }),
    });
    expect(lShape.compartments.stash).toEqual([{ w: 2, h: 2, cells: [true, true, true, false] }]);
  });
});

describe('migrateParams - cutout fields the schema leaves optional', () => {
  const bare = { id: 'c1', shape: 'rectangle', x: 4, y: 4, width: 10, depth: 10, cutDepth: 5 };

  it('backfills label, rotation, corner radius and group on bin and lid cutouts', () => {
    const result = migrateParams({
      cutouts: [bare],
      lid: { ...DEFAULT_BIN_PARAMS.lid, cutouts: [bare] },
    } as unknown as Parameters<typeof migrateParams>[0]);
    for (const c of [result.cutouts[0], result.lid.cutouts?.[0]]) {
      expect(c).toMatchObject({ label: '', rotation: 0, cornerRadius: 0, groupId: null });
    }
  });

  it('keeps the values of a complete cutout', () => {
    const complete: Cutout = {
      ...bare,
      shape: 'rectangle',
      rotation: 15,
      cornerRadius: 2,
      label: 'M3',
      groupId: null,
    };
    expect(migrateCutout(complete)).toEqual(complete);
  });
});

describe('migrateParams - cutout fill reference (#3697)', () => {
  it('defaults a design saved before the option existed to the rim', () => {
    // Rim anchoring reproduces the old behaviour exactly, so an existing
    // design's fill plane cannot move just because the option shipped.
    const result = migrateParams({ cutoutConfig: { topOffset: 4 } });
    expect(result.cutoutConfig).toEqual({ topOffset: 4, fillReference: 'rim' });
  });

  it('keeps a stored reference', () => {
    const result = migrateParams({ cutoutConfig: { topOffset: 4, fillReference: 'floor' } });
    expect(result.cutoutConfig.fillReference).toBe('floor');
  });

  it('coerces a value the type no longer allows back to the default', () => {
    // Every load path lands here: share, sync and localStorage all carry data
    // this process did not write, and the declared type is only a claim.
    const result = migrateParams({
      cutoutConfig: { topOffset: 4, fillReference: 'ceiling' },
    } as unknown as Parameters<typeof migrateParams>[0]);
    expect(result.cutoutConfig.fillReference).toBe('rim');
  });
});

describe('migrateParams - cutout spacing', () => {
  type Raw = Parameters<typeof migrateParams>[0];
  const config = (spacing: unknown) =>
    migrateParams({ cutoutConfig: { topOffset: 4, spacing } } as unknown as Raw).cutoutConfig;

  it('stores no spacing for a design saved without one, so its fingerprint stays the same', () => {
    expect('spacing' in migrateParams({ cutoutConfig: { topOffset: 4 } }).cutoutConfig).toBe(false);
  });

  it('keeps a stored spacing', () => {
    const spacing = { keepApart: true, gapMm: -1.5, measureFrom: 'hole' };
    expect(config(spacing).spacing).toEqual(spacing);
  });

  it('coerces each field the type does not allow, and drops a spacing that is not an object', () => {
    expect(config({ keepApart: 'yes', gapMm: 99, measureFrom: 'rim', extra: 1 }).spacing).toEqual({
      keepApart: false,
      gapMm: 20,
      measureFrom: 'feature',
    });
    expect(config({ keepApart: true }).spacing).toEqual({
      keepApart: true,
      gapMm: 1.2,
      measureFrom: 'feature',
    });
    expect('spacing' in config('wide')).toBe(false);
    expect('spacing' in config([true, 1.2, 'hole'])).toBe(false);
  });

  it('keeps a cutout keepApart only when it is a boolean', () => {
    const cutout = (keepApart: unknown) => ({
      id: 'p',
      shape: 'rectangle',
      x: 0,
      y: 0,
      width: 10,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      keepApart,
    });
    const [apart, overlap, junk] = migrateParams({
      cutouts: [cutout(true), cutout(false), cutout('yes')],
    } as unknown as Raw).cutouts;
    expect([apart.keepApart, overlap.keepApart]).toEqual([true, false]);
    expect('keepApart' in junk).toBe(false);
  });
});

describe('migrateParams - cutout top offset coercion (#3697)', () => {
  const migrate = (topOffset: unknown): number =>
    migrateParams({ cutoutConfig: { topOffset } } as unknown as Parameters<typeof migrateParams>[0])
      .cutoutConfig.topOffset;

  it('keeps a sane stored value', () => {
    expect(migrate(4)).toBe(4);
  });

  it('replaces a value that is not a number', () => {
    // The server bounds this on publish, but a design already in localStorage
    // or arriving over sync never touches that path. The generator reads
    // `wallHeight - topOffset` as its cutting plane, so a string lands there as
    // NaN and drops every cutout without saying why.
    expect(migrate('abc')).toBe(0);
    expect(migrate(null)).toBe(0);
    expect(migrate(undefined)).toBe(0);
  });

  it('replaces a non-finite value', () => {
    expect(migrate(Number.NaN)).toBe(0);
    expect(migrate(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('clamps a negative offset, which would raise the fill above the rim', () => {
    expect(migrate(-5)).toBe(0);
  });

  it('clamps an offset no bin could have', () => {
    expect(migrate(1e9)).toBe(DESIGNER_CONSTRAINTS.MAX_WALL_HEIGHT_MM);
  });
});

describe('repeat label list migration', () => {
  const repeat = (labels: unknown) => ({
    mode: 'grid' as const,
    cols: 2,
    rows: 1,
    pitchX: 20,
    pitchY: 20,
    count: 2,
    radius: 20,
    startAngle: 0,
    rotateToCenter: false,
    labels,
  });

  const migrateCutoutWithArray = (labels: unknown): BinParams['cutouts'][number] =>
    migrateParams({
      cutouts: [
        {
          id: 'c1',
          shape: 'circle',
          x: 0,
          y: 0,
          width: 10,
          depth: 10,
          cutDepth: 5,
          rotation: 0,
          cornerRadius: 0,
          label: 'Bit',
          groupId: null,
          array: repeat(labels),
        },
      ],
    } as Partial<BinParams>).cutouts[0];

  it('keeps a well-formed list by reference, so the fingerprint is untouched', () => {
    const labels = ['Upcut', '', 'Flush'];
    expect(migrateCutoutWithArray(labels).array?.labels).toEqual(labels);
  });

  it('leaves a repeat that predates the list without one', () => {
    expect(migrateCutoutWithArray(undefined).array?.labels).toBeUndefined();
  });

  it('drops a list that is not an array at all', () => {
    expect(migrateCutoutWithArray('Upcut, Downcut').array?.labels).toBeUndefined();
  });

  it('caps the list at one label per copy the repeat could expand to', () => {
    const flood = Array<string>(500).fill('x');
    expect(migrateCutoutWithArray(flood).array?.labels).toHaveLength(400);
  });

  it('clamps an entry to one engraved line and blanks a non-string', () => {
    const migrated = migrateCutoutWithArray(['a'.repeat(120), 42, null]);
    expect(migrated.array?.labels?.[0]).toHaveLength(50);
    expect(migrated.array?.labels?.[1]).toBe('');
    expect(migrated.array?.labels?.[2]).toBe('');
  });
});

describe('legacy grouped repeat migration', () => {
  const row: CutoutArrayConfig = {
    mode: 'grid',
    cols: 3,
    rows: 1,
    pitchX: 30,
    pitchY: 30,
    count: 3,
    radius: 20,
    startAngle: 0,
    rotateToCenter: false,
  };

  const member = (over: Partial<BinParams['cutouts'][number]>) => ({
    id: 'x',
    shape: 'rectangle' as const,
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: 'g1',
    groupOp: 'union' as const,
    ...over,
  });

  const migrate = (cutouts: BinParams['cutouts']) => migrateParams({ cutouts }).cutouts;

  it("spreads a lone member's repeat across its group", () => {
    // Repeating a loose cutout and THEN grouping it left the config on that
    // member alone. The worker has always cut every copy, so the group is made
    // consistent rather than read as un-repeated.
    const migrated = migrate([member({ id: 'a', array: row }), member({ id: 'b', x: 40 })]);
    expect(migrated.map((c) => c.array?.cols)).toEqual([3, 3]);
  });

  it('leaves a group whose members ask for different patterns untouched', () => {
    const migrated = migrate([
      member({ id: 'a', array: row }),
      member({ id: 'b', x: 40, array: { ...row, cols: 4 } }),
    ]);
    expect(migrated.map((c) => c.array?.cols)).toEqual([3, 4]);
  });

  it('leaves a group with no repeat alone', () => {
    const migrated = migrate([member({ id: 'a' }), member({ id: 'b', x: 40 })]);
    expect(migrated.every((c) => c.array === undefined)).toBe(true);
  });

  it('does not touch a loose cutout that repeats', () => {
    const migrated = migrate([
      member({ id: 'a', groupId: null, array: row }),
      member({ id: 'b', groupId: null, x: 40 }),
    ]);
    expect(migrated.map((c) => c.array?.cols)).toEqual([3, undefined]);
  });
});

describe('cutoutGroupNames', () => {
  const cut = (over: Partial<Cutout> & { id: string }): Cutout => ({
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  });

  it('keeps names for groups the design still has', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a', groupId: 'gA', parentGroups: ['outer'] })],
      cutoutGroupNames: { outer: 'Socket tray', gA: 'Ratchet' },
    });
    expect(migrated.cutoutGroupNames).toEqual({ outer: 'Socket tray', gA: 'Ratchet' });
  });

  it('drops names for groups nothing references', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a' })],
      cutoutGroupNames: { ghost: 'Gone' },
    });
    expect(migrated.cutoutGroupNames).toBeUndefined();
  });

  it('keeps a name referenced only by a raised shape', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a' })],
      raisedShapes: [cut({ id: 'r', groupId: 'tube' })],
      cutoutGroupNames: { tube: 'Spool peg' },
    });
    expect(migrated.cutoutGroupNames).toEqual({ tube: 'Spool peg' });
  });

  it('keeps a name referenced only by a LID cutout', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a' })],
      lid: { cutouts: [cut({ id: 'l', groupId: 'lidGroup' })] },
      cutoutGroupNames: { lidGroup: 'Vent' },
    } as never);
    expect(migrated.cutoutGroupNames).toEqual({ lidGroup: 'Vent' });
  });

  it('drops a whitespace-only name rather than persisting an inert entry', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a', groupId: 'gA' })],
      cutoutGroupNames: { gA: '   ' },
    });
    expect(migrated.cutoutGroupNames).toBeUndefined();
  });

  it('trims a padded name to what the editor would show', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a', groupId: 'gA' })],
      cutoutGroupNames: { gA: '  Socket tray  ' },
    });
    expect(migrated.cutoutGroupNames).toEqual({ gA: 'Socket tray' });
  });

  it('clamps a name the server would reject', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a', groupId: 'gA' })],
      cutoutGroupNames: { gA: 'x'.repeat(200) },
    });
    expect(migrated.cutoutGroupNames?.gA).toHaveLength(MAX_GROUP_NAME_LENGTH);
  });

  it('rejects a non-object or non-string entry', () => {
    expect(
      migrateParams({
        cutouts: [cut({ id: 'a', groupId: 'g' })],
        cutoutGroupNames: 'nope',
      } as never).cutoutGroupNames
    ).toBeUndefined();
    expect(
      migrateParams({
        cutouts: [cut({ id: 'a', groupId: 'g' })],
        cutoutGroupNames: { g: 42 },
      } as never).cutoutGroupNames
    ).toBeUndefined();
  });
});

describe('normalizeGroupChains', () => {
  const cut = (over: Partial<Cutout> & { id: string }): Cutout => ({
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  });

  it('settles members that disagree about their ancestry on the first one', () => {
    const migrated = migrateParams({
      cutouts: [
        cut({ id: 'a', groupId: 'gA', parentGroups: ['outer'] }),
        cut({ id: 'b', groupId: 'gA', parentGroups: ['elsewhere'] }),
      ],
    });
    const byId = Object.fromEntries(migrated.cutouts.map((c) => [c.id, c]));
    expect(byId.b.parentGroups).toEqual(['outer']);
  });

  it('strips the container reading from an id used both ways', () => {
    // `gA` is a boolean group AND claimed as an ancestor — the boolean wins,
    // or a subgroup could change what its op fuses.
    const migrated = migrateParams({
      cutouts: [
        cut({ id: 'a', groupId: 'gA' }),
        cut({ id: 'b', groupId: 'gB', parentGroups: ['gA'] }),
      ],
    });
    const byId = Object.fromEntries(migrated.cutouts.map((c) => [c.id, c]));
    expect(byId.b.parentGroups).toBeUndefined();
    expect(byId.b.groupId).toBe('gB');
  });

  it('truncates a chain past the depth cap', () => {
    const tooDeep = Array.from({ length: 20 }, (_, i) => `g${i}`);
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a', groupId: 'leaf', parentGroups: tooDeep })],
    });
    expect(migrated.cutouts[0].parentGroups).toHaveLength(MAX_PARENT_GROUPS);
  });

  it('drops junk entries from a hand-authored chain', () => {
    const migrated = migrateParams({
      cutouts: [cut({ id: 'a', groupId: 'gA', parentGroups: ['outer', '', 'outer', 42] as never })],
    });
    expect(migrated.cutouts[0].parentGroups).toEqual(['outer']);
  });
});

describe('migrateParams - low-profile flag', () => {
  it('keeps a stored low-profile foot', () => {
    const migrated = migrateParams({ base: { ...DEFAULT_BIN_PARAMS.base, lowProfile: true } });
    expect(migrated.base.lowProfile).toBe(true);
  });

  // `params` is hashed wholesale for the community duplicate guard, so a
  // standard design must not gain the key in either form.
  it('stores nothing for a standard foot, absent or false', () => {
    expect('lowProfile' in migrateParams({ base: DEFAULT_BIN_PARAMS.base }).base).toBe(false);
    const stale = migrateParams({ base: { ...DEFAULT_BIN_PARAMS.base, lowProfile: false } });
    expect('lowProfile' in stale.base).toBe(false);
  });
});

describe('migrateParams - lip notches flag', () => {
  it('keeps notches that are on', () => {
    const migrated = migrateParams({ base: { ...DEFAULT_BIN_PARAMS.base, lipNotches: true } });
    expect(migrated.base.lipNotches).toBe(true);
  });

  it('stores nothing when off, absent or false', () => {
    expect('lipNotches' in migrateParams({ base: DEFAULT_BIN_PARAMS.base }).base).toBe(false);
    const stale = migrateParams({ base: { ...DEFAULT_BIN_PARAMS.base, lipNotches: false } });
    expect('lipNotches' in stale.base).toBe(false);
  });
});

describe('migrateParams - corner holes flag', () => {
  it('keeps corner-only holes that are on', () => {
    const migrated = migrateParams({ base: { ...DEFAULT_BIN_PARAMS.base, cornerHolesOnly: true } });
    expect(migrated.base.cornerHolesOnly).toBe(true);
  });

  it('stores nothing when off, absent or false', () => {
    expect('cornerHolesOnly' in migrateParams({ base: DEFAULT_BIN_PARAMS.base }).base).toBe(false);
    const stale = migrateParams({ base: { ...DEFAULT_BIN_PARAMS.base, cornerHolesOnly: false } });
    expect('cornerHolesOnly' in stale.base).toBe(false);
  });
});

describe('migrateParams draft', () => {
  it('holds a stored lean to 45 degrees and derives the flare from it', () => {
    const taper = {
      enabled: true,
      profile: 'draft' as const,
      bandHeight: 0,
      left: 0,
      right: 0,
      front: 0,
      back: 0,
      angleDeg: { left: 0, right: 60, front: 0, back: 0 },
    };
    const migrated = migrateParams({
      ...DEFAULT_BIN_PARAMS,
      overhang: { enabled: true, left: 0, right: 0, front: 0, back: 0, taper },
    });
    expect(migrated.overhang?.taper?.angleDeg?.right).toBe(45);
    expect(migrated.overhang?.taper?.right).toBeGreaterThan(0);
    expect(migrated.overhang?.right).toBe(migrated.overhang?.taper?.right);
  });
});

describe('migrateParams slant', () => {
  it('leaves no slant key on an upright design', () => {
    expect(migrateParams({ ...DEFAULT_BIN_PARAMS }).slant).toBeUndefined();
  });

  it('normalizes a stored slant and drops the stacking lip it rules out', () => {
    const migrated = migrateParams({
      ...DEFAULT_BIN_PARAMS,
      slant: { angleDeg: 70, side: 'back', endSupport: false },
    });
    expect(migrated.slant).toEqual({ angleDeg: 60, side: 'back' });
    expect(migrated.base.stackingLip).toBe(false);
  });

  it('strips a malformed slant and keeps the lip', () => {
    const migrated = migrateParams({
      ...DEFAULT_BIN_PARAMS,
      slant: { angleDeg: 30, side: 'sideways' },
    } as unknown as Parameters<typeof migrateParams>[0]);
    expect(migrated.slant).toBeUndefined();
    expect(migrated.base.stackingLip).toBe(true);
  });

  it('keeps the lip when a blocker cancels the slant', () => {
    const migrated = migrateParams({
      ...DEFAULT_BIN_PARAMS,
      slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true },
      slant: { angleDeg: 30, side: 'back' },
    });
    expect(migrated.slant).toEqual({ angleDeg: 30, side: 'back' });
    expect(migrated.base.stackingLip).toBe(true);
  });
});

describe('migrateParams - split to fit the bed', () => {
  it('keeps splitting turned off', () => {
    expect(migrateParams({ ...DEFAULT_BIN_PARAMS, splitToFitBed: false }).splitToFitBed).toBe(
      false
    );
  });

  // `params` is hashed wholesale for the community duplicate guard, so a design
  // that splits must not gain the key in either form.
  it('stores nothing when on, absent or true', () => {
    expect('splitToFitBed' in migrateParams({ ...DEFAULT_BIN_PARAMS })).toBe(false);
    const explicit = migrateParams({ ...DEFAULT_BIN_PARAMS, splitToFitBed: true });
    expect('splitToFitBed' in explicit).toBe(false);
  });

  it('reads a malformed value as on', () => {
    const corrupt = { ...DEFAULT_BIN_PARAMS, splitToFitBed: 'no' } as unknown as BinParams;
    expect('splitToFitBed' in migrateParams(corrupt)).toBe(false);
  });

  it('carries into the defaults for new bins', () => {
    const style = extractStyleDefaults({ ...DEFAULT_BIN_PARAMS, splitToFitBed: false });
    expect(migrateParams(style).splitToFitBed).toBe(false);
  });
});

describe('raised shapes migration', () => {
  const shape = (over: Partial<Cutout> & { id: string }): Cutout => ({
    shape: 'circle',
    x: 10,
    y: 10,
    width: 8,
    depth: 8,
    cutDepth: 20,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  });

  it('keeps raised shapes through a load', () => {
    const migrated = migrateParams({ raisedShapes: [shape({ id: 'peg' })] });
    expect(migrated.raisedShapes?.map((c) => [c.id, c.shape, c.cutDepth])).toEqual([
      ['peg', 'circle', 20],
    ]);
  });

  it('stores nothing when there are none', () => {
    expect(JSON.stringify(migrateParams({}))).not.toContain('raisedShapes');
    expect(JSON.stringify(migrateParams({ raisedShapes: [] }))).not.toContain('raisedShapes');
  });

  it('drops shapes that cannot stand as a solid', () => {
    const migrated = migrateParams({
      raisedShapes: [
        shape({ id: 'peg' }),
        shape({ id: 'imprint', shape: 'mesh' }),
        shape({ id: 'caption', shape: 'text' }),
      ],
    });
    expect(migrated.raisedShapes?.map((c) => c.id)).toEqual(['peg']);
  });

  it('truncates past the cap', () => {
    const many = Array.from({ length: MAX_RAISED_SHAPES + 3 }, (_, i) => shape({ id: `p${i}` }));
    expect(migrateParams({ raisedShapes: many }).raisedShapes).toHaveLength(MAX_RAISED_SHAPES);
  });

  it('is per-design geometry, not a style default', () => {
    expect(STYLE_DEFAULT_OMIT_KEYS).toContain('raisedShapes');
  });
});

/** Designs as older versions, other devices and hand-written files hold them. */
const OLD_DESIGNS: Record<string, Record<string, unknown>> = {
  'the first saved format': {
    width: 2,
    depth: 3,
    height: 4,
    base: { style: 'magnet', solid: true },
    scoop: true,
    dividers: { x: 2, y: 1, thickness: 1.5 },
    walls: { front: 80, back: 0, left: 50, right: 0 },
    eco: { honeycombWall: { mode: 'light' } },
  },
  'objects from before their later fields': {
    base: { style: 'magnet', magnetDiameter: 6.5, magnetDepth: 2 },
    scoop: { enabled: true, radius: 10, allRows: true },
    label: { enabled: true, depth: 15 },
    walls: { front: { width: 80 } },
    handles: {
      enabled: true,
      shape: 'u-shape',
      depth: 9,
      filletRadius: 2,
      left: { enabled: true },
    },
    slide: { enabled: true },
    slotConfig: { x: { pitch: 15 } },
    dividerPieces: { thickness: 2 },
    compartments: { cols: 2, rows: 1, cells: [0, 1], compartmentTexts: ['Nuts', ''] },
    cutoutConfig: { topOffset: 2 },
    wallPattern: { enabled: true, pattern: 'honeycomb', scale: 0.5 },
    floorPattern: { enabled: true },
    splitConnectors: { enabled: false },
    textDefaults: { depth: 0.6 },
  },
  'an old lid': {
    lid: {
      enabled: true,
      fit: 'tight',
      wallThickness: 1.2,
      topThickness: 1,
      clickRails: true,
      extraHeightMm: 4,
      retentionMagnet: { diameter: 6, depth: 2 },
      tray: { enabled: true },
    },
  },
  'a lid with every later switch': {
    lid: {
      enabled: true,
      clickRails: { front: true, back: false, left: false, right: false },
      heightUnits: 2.4,
      topThicknessMm: 1.6,
      relieveInterior: true,
      fill: true,
      grip: { mode: 'scallop' },
      slide: { clearanceMm: 0.3 },
      hinge: { catchMode: 'none' },
      mateClearanceMm: 0.2,
    },
  },
  'a lid base with a sliding joint': {
    base: { style: 'lid', trayBottom: { attachment: 'slide', extraHeightMm: 2 } },
  },
  'old colours': {
    height: 3,
    featureColors: {
      enabled: true,
      body: 'slot1',
      lip: { frontLeft: '#3b82f6', frontRight: '#22c55e' },
      labelTab: 'slot3',
      topAccent: { enabled: true, heightMm: 500, color: 'slot4' },
    },
  },
  'old text on the outside': {
    surfaceText: {
      walls: { front: ' Front ', diagonal: 'x' },
      lidText: 'Lid',
      wallAlign: 'top',
      style: { mode: 'emboss', font: 'comic-sans' },
    },
    wallLabelSlots: { enabled: true, sides: { front: true } },
  },
  'old cutouts': {
    style: 'solid',
    cutouts: [
      { id: 'scoop', shape: 'rectangle', x: 4, y: 4, width: 20, depth: 10, scoopRadius: 3 },
      {
        id: 'repeat',
        shape: 'circle',
        x: 30,
        y: 4,
        width: 8,
        depth: 8,
        cutDepth: 5,
        groupId: 'g1',
        groupOp: 'union',
        array: {
          mode: 'grid',
          cols: 3,
          rows: 1,
          pitchX: 12,
          pitchY: 12,
          count: 3,
          radius: 20,
          startAngle: 0,
          rotateToCenter: false,
        },
      },
      { id: 'joined', shape: 'circle', x: 30, y: 8, width: 8, depth: 8, groupId: 'g1' },
      {
        id: 'knife',
        shape: 'knifeSlot',
        x: 4,
        y: 20,
        width: 60,
        depth: 4,
        cutDepth: 20,
        knife: { bladeLengthMm: 60, handleDiameterMm: 24 },
      },
      { id: 'lost', shape: 'mesh', meshId: 'gone', x: 0, y: 0, width: 5, depth: 5 },
    ],
    meshAssets: { stray: { name: 'wrench', data: 'AAAA', triangleCount: 12 } },
    cutoutGroupNames: { g1: ' Bits ', g9: 'Nobody' },
    cutoutToolSets: { g9: { kind: 'sockets' } },
    knifeRest: { enabled: true, mode: 'companion' },
    raisedShapes: [{ id: 'peg', shape: 'circle', x: 9, y: 9, width: 8, depth: 8, cutDepth: 20 }],
  },
  'optional settings that are on': {
    height: 6,
    interiorFilletMm: 3,
    splitToFitBed: false,
    splitMode: 'gridLines',
    labelList: [['M3', 'M4'], ['M5']],
    slant: { angleDeg: 10, side: 'left' },
    pullTab: { enabled: true, wall: 'width' },
    extraWallHeightMm: 5,
    dividerPieces: { pieceFit: 0.15 },
    wallPattern: { enabled: true, pattern: 'slots', webThickness: 1.6, sides: { left: false } },
    base: { style: 'standard', lowProfile: true, lipNotches: true, feetPinDiameter: 5 },
  },
  'optional settings at the value that stores nothing': {
    interiorFilletMm: 0,
    splitToFitBed: true,
    labelList: [],
    slant: { angleDeg: 0, side: 'left' },
    raisedShapes: [],
    meshAssets: {},
    surfaceText: { lidText: '  ' },
    base: { tile: false, lowProfile: false, lipNotches: false, cornerHolesOnly: false },
    lid: { fill: false },
  },
  'fields that are kept as they are stored': {
    width: 99,
    depth: '2',
    height: 5,
    fractionalEdgeX: 'middle',
    fractionalEdgeManualX: true,
    gridUnitMm: 50,
    gridUnitMmY: 22,
    magnetAnchor: 'center',
    nozzleSizeMm: 0.6,
    heightUnitMm: 5,
    wallThickness: -1,
    cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    settingFromLater: { on: true },
  },
  'a lean that is too steep': {
    height: 3,
    overhang: {
      left: 5,
      right: 0,
      front: 0,
      back: 0,
      taper: {
        profile: 'draft',
        left: 5,
        right: 0,
        front: 0,
        back: 0,
        angleDeg: { left: 89, right: 0, front: 0, back: 0 },
      },
    },
  },
  'damaged values': {
    base: { style: 'lid', magnetClearance: 'x', trayBottom: 7 },
    interiorFilletMm: 'round',
    splitToFitBed: 'no',
    splitMode: 'diagonal',
    labelList: 'M3',
    slant: { angleDeg: 'steep', side: 'up' },
    extraWallHeightMm: 9999,
    handles: { shape: 'star' },
    slide: { railMount: 'roof' },
    dividerPieces: { pieceFit: 'loose' },
    cutoutConfig: { topOffset: '3', fillReference: 'moon' },
    wallPattern: { enabled: 1, pattern: 'gone', scale: 7, webThickness: 99, dividers: 'yes' },
    floorPattern: { enabled: 'yes', pattern: 'gone', scale: -1 },
    featureColors: { enabled: true, topAccent: 4 },
    surfaceText: 'label',
    wallLabelSlots: 'front',
    knifeRest: 3,
    lid: { clickRails: 9, clickRailCoverage: 'all', extraHeightMm: 'tall', topThicknessMm: 99 },
  },
};

/**
 * A changed line here is a stored design that loads as another design. A new
 * fingerprint also hides a published design from the duplicate guard of the
 * community, so an optional setting that nobody used must stay an absent key.
 */
describe('migrateParams - recorded output', () => {
  /** Shows a key that is present but undefined, which JSON would leave out. */
  const sorted = (_key: string, value: unknown): unknown => {
    if (value === undefined) return '(undefined)';
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  const load = (stored: unknown): Record<string, string> => {
    const migrated = migrateParams(JSON.parse(JSON.stringify(stored)) as MigrateInput);
    return {
      ...Object.fromEntries(
        Object.entries(migrated).map(([key, value]) => [key, JSON.stringify(value, sorted)])
      ),
      '(fingerprint)': communityParamsFingerprint({ ...migrated }),
    };
  };
  const EMPTY = load({});
  const differences = (stored: unknown): Record<string, string> => {
    const loaded = load(stored);
    return Object.fromEntries(
      [...new Set([...Object.keys(EMPTY), ...Object.keys(loaded)])]
        .filter((key) => loaded[key] !== EMPTY[key])
        .map((key) => [key, loaded[key] ?? '(absent)'])
    );
  };

  it('completes an empty design', () => {
    expect(EMPTY).toMatchSnapshot();
  });

  it.each(EXAMPLE_DESIGNS.map(({ id, params }) => [id, params] as const))(
    'loads the example %s',
    (_id, params) => {
      expect(differences(params)).toMatchSnapshot();
    }
  );

  it.each(Object.entries(OLD_DESIGNS))('loads %s', (_name, stored) => {
    expect(differences(stored)).toMatchSnapshot();
  });
});

/**
 * The type check proves that each field is in one list. A stored `null` shows
 * which list is right: it comes back only when a field has no line of its own.
 */
describe('migrateParams - how each field is read', () => {
  const load = (key: keyof BinParams, stored: unknown): unknown =>
    migrateParams({ [key]: stored })[key];

  it.each(HANDLED_KEYS)('replaces a null %s', (key) => {
    expect(load(key, null)).not.toBeNull();
  });

  it.each(STORED_AS_IS)('keeps a null %s', (key) => {
    expect(load(key, null)).toBeNull();
  });

  // A line with only `?? default` passes the test above and still loads junk raw.
  it('loads a value of the wrong type raw only for style and inserts', () => {
    const junk = ['junk'];
    expect(HANDLED_KEYS.filter((key) => load(key, junk) === junk)).toEqual(['style', 'inserts']);
  });
});

describe('migrateParams - overhang', () => {
  const overhangOf = (stored: unknown): BinParams['overhang'] =>
    migrateParams({ overhang: stored } as Partial<BinParams>).overhang;

  it.each([
    [{}, { left: 0, right: 0, front: 0, back: 0 }],
    [
      { enabled: true, left: 2 },
      { enabled: true, left: 2, right: 0, front: 0, back: 0 },
    ],
    [{ left: null }, { left: 0, right: 0, front: 0, back: 0 }],
    [
      { left: Number.NaN, right: 'x', front: 1, back: Infinity },
      { left: 0, right: 0, front: 1, back: 0 },
    ],
  ])('sets each absent or broken side of %j to 0', (stored, expected) => {
    expect(overhangOf(stored)).toEqual(expected);
  });

  it.each([[[]], [7], ['wide'], [null]])('reads an overhang of %j as no overhang', (stored) => {
    expect(migrateParams({ overhang: stored } as unknown as Partial<BinParams>)).toEqual(
      migrateParams({})
    );
  });

  const { MIN_OVERHANG: MIN, MAX_OVERHANG: MAX, MAX_TAPER } = DESIGNER_CONSTRAINTS;

  it.each(['left', 'right', 'front', 'back'] as const)('limits the %s side', (side) => {
    const sides = { left: 1, right: 1, front: 1, back: 1 };
    expect(overhangOf({ ...sides, [side]: 1_000_000_000 })).toEqual({ ...sides, [side]: MAX });
    expect(overhangOf({ ...sides, [side]: -1 })).toEqual({ ...sides, [side]: MIN });
  });

  it('keeps a rim that is an overhang and the flare of a wall taper', () => {
    const flares = { left: 10, right: MAX_TAPER, front: 0, back: 0 };
    const taper = { profile: 'chamfer', bandHeight: 8, ...flares };
    const rims = { left: MAX + 10, right: MAX + MAX_TAPER, front: MAX, back: MAX };
    expect(overhangOf({ ...rims, taper })).toMatchObject(rims);
  });

  it('keeps each rim of the largest overhang that the store rounds to 0.01 mm', () => {
    const lost = Array.from({ length: MAX_TAPER * 100 }, (_, i) => i / 100).filter((flare) => {
      const taper = { profile: 'chamfer', bandHeight: 8, left: flare, right: 0, front: 0, back: 0 };
      const left = Math.round((MAX + flare) * 100) / 100;
      return overhangOf({ left, right: 0, front: 0, back: 0, taper })?.left !== left;
    });
    expect(lost).toEqual([]);
  });

  it('limits a side to the largest overhang and the flare of its taper', () => {
    const taper = { profile: 'chamfer', bandHeight: 8, left: 10, right: 1e9, front: -5, back: 0 };
    const stored = { left: MAX + 10.51, right: 1e9, front: 1e9, back: MAX + 0.5 };
    const limited = { left: MAX + 10, right: MAX, front: MAX, back: MAX };
    expect(overhangOf({ ...stored, taper })).toMatchObject(limited);
  });

  it('limits the overhang under a draft, and adds the flare of its angle', () => {
    const none = { left: 0, right: 0, front: 0, back: 0 };
    const taper = { profile: 'draft', bandHeight: 0, ...none, angleDeg: { ...none, left: 45 } };
    const rimOf = (left: number) =>
      migrateParams({
        height: 12,
        overhang: { ...none, left, taper },
      } as unknown as Partial<BinParams>).overhang?.left;
    expect([MAX - 1, MAX, MAX + 1, 1e9].map(rimOf)).toEqual([
      MAX - 1 + MAX_TAPER,
      MAX + MAX_TAPER,
      MAX + MAX_TAPER,
      MAX + MAX_TAPER,
    ]);
  });

  it('gives no flare to a side of a taper that is off', () => {
    const flares = { left: MAX_TAPER, right: 0, front: 0, back: 0 };
    const taper = { enabled: false, profile: 'chamfer', bandHeight: 8, ...flares };
    const stored = { left: MAX + MAX_TAPER, right: 0, front: 0, back: 0, taper };
    expect(overhangOf(stored)?.left).toBe(MAX);
  });

  it('keeps an overhang with four finite sides as it is', () => {
    const stored = { left: 1.5, right: 0, front: 2, back: 0.5, feet: true };
    const migrated = overhangOf(stored);

    expect(migrated).toEqual(stored);
    expect(migrated).not.toHaveProperty('enabled');
  });
});

describe('migrateParams lowFront', () => {
  it('leaves no key on a bin with four full walls', () => {
    expect('lowFront' in migrateParams({ ...DEFAULT_BIN_PARAMS })).toBe(false);
  });

  it('clamps a stored low front and strips a malformed one', () => {
    const load = (lowFront: unknown): BinParams['lowFront'] =>
      migrateParams({ ...DEFAULT_BIN_PARAMS, lowFront } as BinParams).lowFront;
    expect(load({ side: 'left', heightMm: 500, angleDeg: 5 })).toEqual({
      side: 'left',
      heightMm: 100,
      angleDeg: 30,
    });
    expect(load({ side: 'up', heightMm: 10, angleDeg: 45 })).toBeUndefined();
    expect(load({ side: 'left', heightMm: 'tall', angleDeg: 45 })).toBeUndefined();
    expect(load(true)).toBeUndefined();
  });
});

describe('migrateParams floorTexture', () => {
  it('leaves no key on a bin with a smooth floor, or with a texture that it cannot read', () => {
    expect('floorTexture' in migrateParams({ ...DEFAULT_BIN_PARAMS })).toBe(false);
    const damaged = { ...DEFAULT_BIN_PARAMS, floorTexture: { pattern: 'waves' } };
    expect('floorTexture' in migrateParams(damaged as unknown as BinParams)).toBe(false);
  });

  it('loads a stored texture, with its size held in range', () => {
    const load = (floorTexture: BinParams['floorTexture']): BinParams['floorTexture'] =>
      migrateParams({ ...DEFAULT_BIN_PARAMS, floorTexture }).floorTexture;
    expect(load({ pattern: 'ribs' })).toEqual({ pattern: 'ribs' });
    expect(load({ pattern: 'diamond', scale: -2 })).toEqual({ pattern: 'diamond', scale: 0 });
  });

  it('keeps straight edges, and leaves no key for a zigzag border', () => {
    const load = (straightEdges: unknown): object | undefined =>
      migrateParams({
        ...DEFAULT_BIN_PARAMS,
        floorTexture: { pattern: 'ribs', straightEdges },
      } as unknown as BinParams).floorTexture;
    expect(load(true)).toEqual({ pattern: 'ribs', straightEdges: true });
    for (const other of [false, 'yes', undefined]) {
      expect(Object.keys(load(other) ?? {})).toEqual(['pattern']);
    }
  });
});

describe('migrateParams lid.texture', () => {
  const load = (texture: unknown): BinParams['lid'] =>
    migrateParams({
      ...DEFAULT_BIN_PARAMS,
      lid: { ...DEFAULT_BIN_PARAMS.lid, texture },
    } as unknown as BinParams).lid;

  it('loads a stored texture, with its size held in range', () => {
    expect(load({ pattern: 'ribs', scale: 4 }).texture).toEqual({ pattern: 'ribs', scale: 1 });
  });

  it('leaves no key on a smooth lid, or on one with a texture that it cannot read', () => {
    for (const other of [undefined, null, { pattern: 'waves' }]) {
      expect('texture' in load(other)).toBe(false);
    }
  });
});

describe('migrateParams wallTexture', () => {
  const load = (wallTexture: unknown): BinParams =>
    migrateParams({ ...DEFAULT_BIN_PARAMS, wallTexture } as unknown as BinParams);

  it('leaves no key on a bin with smooth walls, or with a texture that it cannot read', () => {
    expect('wallTexture' in migrateParams({ ...DEFAULT_BIN_PARAMS })).toBe(false);
    expect('wallTexture' in load({ pattern: 'waves' })).toBe(false);
  });

  it('loads a stored texture beside the one on the floor', () => {
    const stored = {
      pattern: 'ribs',
      sides: { left: true, right: true, front: false, back: true },
    };
    expect(load(stored).wallTexture).toEqual(stored);
    expect('floorTexture' in load(stored)).toBe(false);
  });
});
