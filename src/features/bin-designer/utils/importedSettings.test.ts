import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams } from '@/features/bin-designer/types';
import { parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { OBJECT_DEFS } from '@/features/bin-designer/utils/designRules';
import {
  withImportedTypes,
  withoutWrongTypes,
} from '@/features/bin-designer/utils/importedSettings';
import { BIN_SCHEMA_KEYS } from '@/shared/schema/binSchemaKeys';
import { testT as t } from '@/test/i18nTestUtils';
import { createValidators } from '../../../../scripts/schema/loadSchemas';

type MigrateInput = Parameters<typeof migrateParams>[0];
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

function withNull(path: readonly string[]): Json {
  const copy = structuredClone(example.params);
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
    const found = [...OBJECT_DEFS].flatMap(([path, def]) =>
      BIN_SCHEMA_KEYS[def].flatMap((key) => {
        const at = `${path}.${key}`;
        const { design } = parseDesignJSON(
          JSON.stringify({ ...example, params: withNull(at.split('.')) }),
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
    // The tray of a lid base has its own migration, which runs only for that base.
    expect(found.filter((at) => !at.startsWith('base.trayBottom.'))).toEqual([]);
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

  it('drops each null of a lid tray', () => {
    const keys = ['floorAtBed', 'attachment', 'extraHeightMm', 'clickRails', 'retentionMagnet'];
    const trayBottom = Object.fromEntries(keys.map((key) => [key, null]));
    expect(withImportedTypes({ base: { trayBottom } })).toEqual({ base: { trayBottom: {} } });
  });

  it('drops a nozzle size that is text', () => {
    expect(withImportedTypes({ nozzleSizeMm: 'abc', gridUnitMmY: 'abc' })).toEqual({});
  });

  it('keeps a text where only the default is "auto"', () => {
    const stored = { mode: 'fixed', size: 'abc' };
    expect(withoutWrongTypes(stored, { mode: 'auto', size: 'auto' }, { size: 'auto' })).toEqual({
      mode: 'fixed',
    });
  });
});

describe('a stored design', () => {
  it('keeps each null that the schema permits', () => {
    const side = { enabled: true, width: null, height: null, cornerRadius: null };
    const cutout = { ...((example.params.walls as Json).front as Json), widthMm: null };
    const nulls = { depthMm: null, cornerRadiusTop: null, cornerRadiusBottom: null };
    const stored = {
      ...example.params,
      handles: { ...(example.params.handles as Json), front: side },
      walls: { ...(example.params.walls as Json), front: { ...cutout, ...nulls } },
      lid: { ...(example.params.lid as Json), grip: { mode: 'none', heightMm: null } },
    };
    const opened = migrateParams(stored as unknown as MigrateInput);
    for (const loaded of [opened, load(stored) as unknown as BinParams]) {
      expect(loaded.handles.front).toEqual(side);
      expect(loaded.walls.front).toEqual({ ...cutout, ...nulls });
      expect(loaded.lid.grip.heightMm).toBeNull();
    }
  });

  it('keeps the settings that this version does not know, at each depth', () => {
    const next = { mode: null, size: 'auto' };
    const stored = {
      ...example.params,
      next,
      empty: null,
      base: { ...(example.params.base as Json), next: null },
      overhang: { ...(example.params.overhang as Json), next },
    };
    const loaded = migrateParams(stored as unknown as MigrateInput);
    expect(loaded).toMatchObject({ next, empty: null, base: { next: null }, overhang: { next } });
  });

  it('keeps a text offset with a null axis, which reads as 0', () => {
    const textStyle = { offset: { x: 3, y: null } };
    const label = { ...(example.params.label as Json), textStyle };
    const loaded = migrateParams({ label } as unknown as MigrateInput);
    expect(loaded.label.textStyle).toEqual(textStyle);
  });
});
