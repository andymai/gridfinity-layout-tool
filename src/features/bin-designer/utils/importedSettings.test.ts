import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { OBJECT_DEFS } from '@/features/bin-designer/utils/designRules';
import { DEFAULT_KNIFE_SPEC } from '@/features/bin-designer/types';
import {
  withImportedTypes,
  withoutWrongTypes,
  withStoredTypes,
} from '@/features/bin-designer/utils/importedSettings';
import { BIN_SCHEMA_KEYS } from '@/shared/schema/binSchemaKeys';
import { testT as t } from '@/test/i18nTestUtils';
import { createValidators } from '../../../../scripts/schema/loadSchemas';

type Json = Record<string, unknown>;

const example = JSON.parse(
  readFileSync(join(process.cwd(), 'docs/schemas/examples/bin-design-full.json'), 'utf8')
) as { params: Json };

const POCKET = { id: 'a', shape: 'rectangle', x: 1, y: 2, width: 10, depth: 12, cutDepth: 4 };

function load(changes: Json): Json {
  const params = { ...example.params, ...changes };
  const { design } = parseDesignJSON(JSON.stringify({ ...example, params }), t);
  if (design === null) throw new Error('the import refuses the design');
  return design.params as unknown as Json;
}

function withNull(path: readonly string[], changes: Json): Json {
  const copy = structuredClone({ ...example.params, ...changes });
  let node = copy;
  for (const key of path.slice(0, -1)) {
    if (typeof node[key] !== 'object' || node[key] === null) node[key] = {};
    node = node[key] as Json;
  }
  node[path[path.length - 1]] = null;
  return copy;
}

describe('withImportedTypes', () => {
  it('leaves a valid design as it is', () => {
    const textStyle = { sizeMode: 'fixed', fixedSize: 5, offset: { x: 1, y: 2 } };
    const params = {
      ...example.params,
      label: { ...(example.params.label as Json), textStyle },
      cutouts: [{ ...POCKET, groupId: null, textStyle, textOffset: { x: 1, y: 2 } }],
      cellMask: { cols: 2, rows: 1, cells: [1, 0] },
    };
    expect(JSON.stringify(withImportedTypes(params))).toBe(JSON.stringify(params));
  });

  it('leaves a setting that this version does not know as it is', () => {
    const next = { mode: null, size: 'auto', width: null };
    const params = {
      ...example.params,
      next,
      base: { ...(example.params.base as Json), next: null },
      cutouts: [{ ...POCKET, next }],
    };
    const loaded = load(params);
    expect(loaded.next).toEqual(next);
    expect((loaded.base as Json).next).toBeNull();
    expect((loaded.cutouts as Json[])[0].next).toEqual(next);
  });

  it('leaves no null in a setting of the schema that does not permit it', () => {
    const { binParams: validate } = createValidators();
    const lidBase = { ...(example.params.base as Json), style: 'lid' };
    const found = [...OBJECT_DEFS].flatMap(([path, def]) =>
      BIN_SCHEMA_KEYS[def].flatMap((key) => {
        const at = `${path}.${key}`;
        const { design } = parseDesignJSON(
          JSON.stringify({ ...example, params: withNull(at.split('.'), { base: lidBase }) }),
          t
        );
        if (design === null) return [];
        validate(design.params);
        const pointer = `/${at.replaceAll('.', '/')}`;
        const kept = validate.errors?.some(
          ({ instancePath, keyword }) => instancePath === pointer && keyword !== 'required'
        );
        return kept === true ? [at] : [];
      })
    );
    expect(found).toEqual([]);
  });

  it.each([null, 'abc'])('gives a cutout number of %j a usable value', (value) => {
    for (const key of ['x', 'y', 'width', 'depth', 'cutDepth'] as const) {
      const cutouts = [{ ...POCKET, [key]: value }];
      const loaded = load({ cutouts, lid: { ...(example.params.lid as Json), cutouts } });
      const lists = [loaded.cutouts, (loaded.lid as Json).cutouts] as Json[][];
      for (const [cutout] of lists) {
        expect(cutout[key]).toEqual(expect.any(Number));
        expect(cutout).toMatchObject({ ...POCKET, [key]: cutout[key] });
      }
    }
  });

  it('leaves no null in a cutout setting that does not permit it', () => {
    const optional = BIN_SCHEMA_KEYS.Cutout.filter(
      (key) => !['id', 'shape', 'knife'].includes(key)
    );
    const kept = optional.filter((key) => {
      const [cutout] = load({ cutouts: [{ ...POCKET, [key]: null }] }).cutouts as Json[];
      return cutout[key] === null;
    });
    expect(kept).toEqual(['groupId']);
  });

  it('drops a text in each optional number of a cutout', () => {
    const numbers = [
      ...['scoopRadiusW', 'scoopRadiusD', 'zIndex', 'sides', 'taper', 'clearance'],
      ...['chamferWidth', 'leanDeg', 'textAngle', 'labelPlateWidthU'],
    ];
    const texts = Object.fromEntries(numbers.map((key) => [key, 'abc']));
    const cutouts = [{ ...POCKET, ...texts }];
    const loaded = load({ cutouts, raisedShapes: cutouts });
    for (const [cutout] of [loaded.cutouts, loaded.raisedShapes] as Json[][]) {
      expect(Object.values(cutout)).not.toContain('abc');
    }
  });

  it.each([null, 'abc'])('drops a label size of %j', (value) => {
    const label = { ...(example.params.label as Json), plateFitOffset: value, height: value };
    const loaded = load({ label }).label;
    expect(loaded).not.toHaveProperty('plateFitOffset');
    expect(loaded).not.toHaveProperty('height');
  });

  it('gives a side size that is text the automatic size', () => {
    const walls = Object.fromEntries(
      Object.entries(example.params.walls as Json).map(([key, value]) =>
        typeof value === 'object'
          ? [key, { ...value, widthMm: 'abc', depthMm: 'abc' }]
          : [key, value]
      )
    );
    const side = { enabled: true, width: 'abc', height: 'abc', cornerRadius: 'abc' };
    const sides = { front: side, back: side, left: side, right: side };
    const loaded = load({ walls, handles: { ...(example.params.handles as Json), ...sides } });
    expect(JSON.stringify([loaded.walls, loaded.handles])).not.toContain('abc');
    expect((loaded.walls as Json).interior).toMatchObject({ widthMm: null });
  });

  it('drops a half text offset and keeps the rest of the style', () => {
    const textStyle = { depth: 'abc', margin: 2, offset: { x: 3, y: null } };
    const label = { ...(example.params.label as Json), textStyle };
    const loaded = load({ label, cutouts: [{ ...POCKET, textStyle, textOffset: { x: 3 } }] });
    expect((loaded.label as Json).textStyle).toEqual({ margin: 2 });
    const [cutout] = loaded.cutouts as Json[];
    expect(cutout.textStyle).toEqual({ margin: 2 });
    expect(cutout).not.toHaveProperty('textOffset');
  });

  it.each([{ cols: 6, rows: 4, cells: null }, { cols: null, rows: 1, cells: [1] }, 'abc'])(
    'drops the custom shape %j',
    (cellMask) => {
      expect(load({ cellMask })).not.toHaveProperty('cellMask');
    }
  );

  it('drops a custom slot grid with no cells', () => {
    const customGrid = { cols: 2, rows: 1, cells: null };
    const slotConfig = { ...(example.params.slotConfig as Json), customGrid };
    expect(load({ slotConfig }).slotConfig).not.toHaveProperty('customGrid');
  });

  it('drops a wall draft that is text', () => {
    const overhang = { ...(example.params.overhang as Json), taper: 'abc' };
    expect(load({ overhang }).overhang).not.toHaveProperty('taper');
  });

  it.each([null, 'abc'])('reads %j in a number of a lid base as absent', (value) => {
    const base = { ...(example.params.base as Json), style: 'lid' };
    const retentionMagnet = { diameter: value, clearance: value, depth: value, edgeMagnets: value };
    const trayBottom = { extraHeightMm: value, clickRailCoverage: value, retentionMagnet };
    const wrong = { ...base, magnetClearance: value, feetPinDiameter: value, trayBottom };
    expect(load({ base: wrong })).toEqual(load({ base: { ...base, trayBottom: {} } }));
  });

  it('drops a nozzle size that is text', () => {
    expect(withImportedTypes({ nozzleSizeMm: 'abc', gridUnitMmY: 'abc' })).toEqual({});
  });

  const point = (x: number, y: number): Json => ({
    x,
    y,
    handleIn: { dx: -1, dy: 0 },
    handleOut: { dx: 1, dy: 0 },
    symmetric: true,
  });
  const ARRAY = {
    ...{ mode: 'radial', cols: 2, rows: 1, pitchX: 12, pitchY: 13 },
    ...{ count: 4, radius: 30, startAngle: 15, rotateToCenter: true },
  };
  const KNIFE = {
    ...{ presetId: 'chef', bladeLengthMm: 180, heelHeightMm: 40, spineThicknessMm: 2 },
    ...{ handleWidthMm: 24, handleHeightMm: 20, openEnd: 'start' },
  };
  const INSERT = {
    ...{ id: 'i', templateId: null, shape: 'circle', x: 1, y: 2, width: 10, depth: 11 },
    ...{ cutDepth: 4, rotation: 90, cornerRadius: 1, label: 'Bit' },
  };
  const NOT_VALUES: [unknown][] = [[true], [[1, 2]], [{ a: 1 }]];
  const NOT_NUMBERS: [unknown][] = [[null], ['abc'], ...NOT_VALUES];

  function loadCutout(changes: Json): Json {
    const cutouts = [{ ...POCKET, ...changes }];
    const loaded = load({ cutouts, lid: { ...(example.params.lid as Json), cutouts } });
    const [cutout] = loaded.cutouts as Json[];
    expect((loaded.lid as Json).cutouts).toEqual([{ ...cutout, id: expect.any(String) }]);
    return cutout;
  }

  it.each(NOT_NUMBERS)('gives each number of a repeat a default for %j', (value) => {
    const defaults = { cols: 1, rows: 1, pitchX: 14, pitchY: 16, count: 1, radius: 24 };
    for (const [key, fallback] of Object.entries({ ...defaults, startAngle: 0 })) {
      expect(loadCutout({ array: { ...ARRAY, [key]: value } }).array).toEqual({
        ...ARRAY,
        [key]: fallback,
      });
    }
  });

  it('gives a repeat, a scoop and a cutout a default for a null', () => {
    expect(
      loadCutout({ array: { ...ARRAY, mode: null, rotateToCenter: null, labels: null } }).array
    ).toEqual({ ...ARRAY, mode: 'grid', rotateToCenter: false });
    const scoopEdges = { left: true, right: null, front: 'abc', back: true };
    expect(loadCutout({ scoopEdges }).scoopEdges).toEqual({
      ...{ left: true, right: false, front: false, back: true },
    });
    const cutout = loadCutout({ id: null, shape: null });
    expect(cutout).toMatchObject({ id: expect.any(String), shape: 'rectangle' });
  });

  it.each(NOT_NUMBERS)('cuts the box of a path with a point at %j', (value) => {
    for (const key of ['x', 'y']) {
      const path = [{ ...point(0, 0), [key]: value }, point(20, 0), point(10, 20)];
      expect(loadCutout({ shape: 'path', path })).not.toHaveProperty('path');
    }
  });

  it.each(NOT_NUMBERS)('makes a corner of a path point with a handle of %j', (value) => {
    const rest = [point(20, 0), point(10, 20)];
    for (const side of ['handleIn', 'handleOut']) {
      for (const handle of [{ dx: value, dy: 0 }, { dx: 0, dy: value }, [value], 'abc']) {
        const path = [{ ...point(0, 0), [side]: handle }, ...rest];
        const wanted = [{ ...point(0, 0), [side]: null }, ...rest];
        expect(loadCutout({ shape: 'path', path }).path).toEqual(wanted);
      }
    }
  });

  it.each([null, 'abc'])('drops %j in the symmetric switch of a path point', (value) => {
    const { symmetric: _symmetric, ...open } = point(0, 0);
    const path = [{ ...open, symmetric: value }, point(20, 0), point(10, 20)];
    expect(loadCutout({ shape: 'path', path }).path).toEqual([open, ...path.slice(1)]);
  });

  it.each(NOT_NUMBERS)('gives each size of a knife a default for %j', (value) => {
    for (const key of Object.keys(KNIFE).filter((name) => name.endsWith('Mm'))) {
      expect(loadCutout({ shape: 'knifeSlot', knife: { ...KNIFE, [key]: value } }).knife).toEqual({
        ...KNIFE,
        [key]: DEFAULT_KNIFE_SPEC[key as keyof typeof DEFAULT_KNIFE_SPEC],
      });
    }
  });

  it('gives each size that a knife lacks a default', () => {
    for (const key of Object.keys(KNIFE).filter((name) => name.endsWith('Mm'))) {
      const { [key as keyof typeof KNIFE]: _size, ...rest } = KNIFE;
      expect(loadCutout({ shape: 'knifeSlot', knife: rest }).knife).toEqual({
        ...KNIFE,
        [key]: DEFAULT_KNIFE_SPEC[key as keyof typeof DEFAULT_KNIFE_SPEC],
      });
    }
    const { handleHeightMm: _height, ...low } = KNIFE;
    const knife = { ...low, bladeLengthMm: 'chef' };
    expect(loadCutout({ shape: 'knifeSlot', knife }).knife).toEqual({
      ...KNIFE,
      ...{ bladeLengthMm: 205, handleHeightMm: 22 },
    });
  });

  it('reads the round handle of an older knife', () => {
    const { handleWidthMm: _width, handleHeightMm: _height, ...older } = KNIFE;
    const knife = { ...older, handleDiameterMm: 30 };
    expect(loadCutout({ shape: 'knifeSlot', knife }).knife).toEqual({
      ...older,
      ...{ handleWidthMm: 30, handleHeightMm: 30 },
    });
  });

  it.each(NOT_NUMBERS)('gives the handle of an older knife a size for %j', (value) => {
    const { handleWidthMm: _width, handleHeightMm, ...older } = KNIFE;
    const wrongRound = { ...older, handleDiameterMm: value };
    expect(loadCutout({ shape: 'knifeSlot', knife: wrongRound }).knife).toEqual({
      ...older,
      ...{ handleWidthMm: 26, handleHeightMm: 22 },
    });
    const wrongWidth = { ...older, handleHeightMm, handleWidthMm: value, handleDiameterMm: 30 };
    expect(loadCutout({ shape: 'knifeSlot', knife: wrongWidth }).knife).toEqual({
      ...older,
      ...{ handleWidthMm: 30, handleHeightMm },
    });
  });

  it.each([null, 'abc'])('gives each setting of an insert a default for %j', (value) => {
    const defaults = { x: 0, y: 0, width: 20, depth: 20, cutDepth: 5, rotation: 0 };
    for (const [key, fallback] of Object.entries({ ...defaults, cornerRadius: 0 })) {
      expect(load({ inserts: [{ ...INSERT, [key]: value }] }).inserts).toEqual([
        { ...INSERT, [key]: fallback },
      ]);
    }
    const [insert] = load({ inserts: [{ ...INSERT, id: null, shape: null, label: null }] })
      .inserts as Json[];
    expect(insert).toEqual({
      ...INSERT,
      ...{ id: expect.any(String), shape: 'rectangle', label: '' },
    });
  });

  it.each([null, 'abc'])('refuses %j in a size or an outline of a mesh', (value) => {
    const asset = {
      ...{ name: 'a', data: 'AAAA', triangleCount: 1, sizeMm: { x: 1, y: 1, z: 1 } },
      outlines: [[0, 1, 2].map((x) => ({ x, y: x * x }))],
    };
    const open = (changes: Json): Json =>
      load({
        cutouts: [{ ...POCKET, shape: 'mesh', meshId: 'm' }],
        meshAssets: { m: { ...asset, ...changes } },
      });
    expect(open({}).meshAssets).toEqual({ m: asset });
    expect(() => open({ sizeMm: { x: value, y: 1, z: 1 } })).toThrow('refuses');
    expect(() => open({ outlines: [[{ x: value, y: 1 }]] })).toThrow('refuses');
  });

  it.each(NOT_VALUES)('leaves no %j in a number setting', (value) => {
    const refused = [
      ...['width', 'depth', 'height', 'gridUnitMm', 'heightUnitMm'],
      ...['compartments.cols', 'compartments.rows'],
    ];
    const automatic: Json = {
      'scoop.radius': 'auto',
      'dividerPieces.height': 'auto',
      'lid.grip.heightMm': null,
    };
    const visit = (node: Json, path: readonly string[]): string[] =>
      Object.entries(node).flatMap(([key, now]) => {
        const at = [...path, key];
        if (typeof now === 'object' && now !== null) return visit(now as Json, at);
        return typeof now === 'number' ? [at.join('.')] : [];
      });
    const paths = visit(example.params, []);
    expect(paths).toContain('label.depth');
    const valueAt = (params: unknown, path: string): unknown =>
      path.split('.').reduce<unknown>((node, key) => (node as Json | undefined)?.[key], params);
    const wrong = paths.filter((path) => {
      const params = structuredClone(example.params);
      const at = path.split('.');
      const holder = valueAt(params, at.slice(0, -1).join('.')) ?? params;
      (holder as Json)[at[at.length - 1]] = value;
      const { design } = parseDesignJSON(JSON.stringify({ ...example, params }), t);
      if (design === null) return !refused.includes(path) && !path.startsWith('compartments.cells');
      const next = valueAt(design.params, path);
      return next !== automatic[path] && typeof next !== 'number';
    });
    expect(wrong).toEqual([]);
  });

  it.each(NOT_VALUES)('gives a color of %j the default color', (color) => {
    const names = ['body', 'labelTab', 'base', 'scoop', 'dividers', 'text', 'lid'];
    for (const name of names) {
      const featureColors = { ...(example.params.featureColors as Json), [name]: color };
      expect((load({ featureColors }).featureColors as Json)[name]).toMatch(/^#[\da-f]{6}$/);
    }
  });

  it('leaves a setting inside a cutout that this version does not know as it is', () => {
    const next = { size: null, mode: ['abc'] };
    const path = [
      { ...point(0, 0), handleIn: { dx: 1, dy: 1, next }, next },
      point(20, 0),
      point(10, 20),
    ];
    const cutout = {
      ...{ shape: 'path', path, next },
      ...{ array: { ...ARRAY, next }, knife: { ...KNIFE, next } },
    };
    expect(loadCutout(cutout)).toMatchObject(cutout);
    expect(load({ inserts: [{ ...INSERT, next }] }).inserts).toEqual([{ ...INSERT, next }]);
  });

  it('repairs only the import, not a stored design', () => {
    const stored = {
      ...example.params,
      label: { ...(example.params.label as Json), depth: true },
      cutouts: [{ ...POCKET, id: null, array: { ...ARRAY, pitchX: 'abc' } }],
      inserts: [{ ...INSERT, x: null }],
    };
    expect(withStoredTypes(stored)).toEqual(stored);
  });

  it('keeps a text where only the default is "auto"', () => {
    const stored = { mode: 'fixed', size: 'abc' };
    expect(withoutWrongTypes(stored, { mode: 'auto', size: 'auto' }, { size: 'auto' })).toEqual({
      mode: 'fixed',
    });
  });
});
