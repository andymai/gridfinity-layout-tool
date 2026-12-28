import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createValidators } from '../../../../scripts/schema/loadSchemas';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { migrateParams } from '../constants/paramMigration';
import { EXAMPLE_DESIGNS } from '../data/examples';
import { designStoreAdapter } from '../storage/designStoreAdapter';
import type { BinParams } from '../types';
import { isStorable } from './storableParams';

type Json = Record<string, unknown>;
type Path = readonly (string | number)[];

const { binParams: matchesSchema } = createValidators();
const EXAMPLE = 'docs/schemas/examples/bin-design-full.json';

const MESH = {
  name: 'pliers',
  data: 'AAAA',
  triangleCount: 12,
  sizeMm: { x: 60, y: 20, z: 10 },
  outlines: [[{ x: 0, y: 0 }]],
};

/** The full example, with the optional parts that it leaves out. */
const FULL: Json = {
  ...(JSON.parse(readFileSync(EXAMPLE, 'utf8')) as { params: Json }).params,
  gridUnitMmY: 40,
  nozzleSizeMm: 0.4,
  interiorFilletMm: 2,
  splitToFitBed: true,
  splitMode: 'grid',
  cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
  slant: { angleDeg: 10, towards: 'front' },
  knifeRest: { enabled: true, style: 'companion', gapMm: 20 },
  meshAssets: { pliers: MESH },
  wallLabelSlots: {
    enabled: true,
    sides: { front: true, back: false, left: false, right: false },
    everyCells: 1,
  },
};

const sent = (params: unknown): unknown => JSON.parse(JSON.stringify(params));

/** The path of each value in a design, and of each object that holds others. */
function pathsOf(value: unknown, path: Path = []): Path[] {
  const inside =
    typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([key, child]) => pathsOf(child, [...path, key]))
      : [];
  return path.length > 0 ? [path, ...inside] : inside;
}

/** The design with one value replaced, or removed when the new value is undefined. */
function withValue(design: Json, path: Path, value: unknown): Json {
  const copy = structuredClone(design);
  const parent = path.slice(0, -1).reduce<Json>((at, key) => at[key] as Json, copy);
  parent[path[path.length - 1]] = value;
  return copy;
}

const stored = async (params: unknown): Promise<unknown> =>
  (await designStoreAdapter.prepareBinParams(sent(params)))?.params;

describe('a design with one changed setting', () => {
  it.each([
    ['null', null],
    ['a text', 'abc'],
    ['a negative number', -1],
    ['a very large number', 1e300],
    ['an object', { a: 1 }],
    ['no value', undefined],
  ])('is stored only when it matches the schema: %s', async (_name, value) => {
    const wrong: string[] = [];
    let left = 0;
    for (const path of pathsOf(FULL)) {
      const params = await stored(withValue(FULL, path, value));
      if (params === undefined) left++;
      else if (!matchesSchema(sent(params))) wrong.push(path.join('.'));
    }
    expect(wrong).toEqual([]);
    expect(left).toBeGreaterThan(0);
  });

  it.each([
    ['a wall taper with no profile, band and sides', { overhang: { taper: { enabled: true } } }],
    ['a slot pitch near zero', { slotConfig: { x: { enabled: true, pitch: 1e-9 } } }],
    ['too few cells', { compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 12 } }],
    ['a floor larger than the limit', { width: 50, depth: 50 }],
    ['too many old dividers', { compartments: undefined, dividers: { x: 1e7, y: 0 } }],
  ])('is not stored: %s', async (_name, change) => {
    const { overhang, slotConfig, ...others } = change as Record<string, Json>;
    const params = {
      ...DEFAULT_BIN_PARAMS,
      ...others,
      slotConfig: { ...DEFAULT_BIN_PARAMS.slotConfig, ...slotConfig },
      ...(overhang
        ? { overhang: { enabled: true, left: 4, right: 0, front: 0, back: 0, ...overhang } }
        : {}),
    };
    expect(await stored(params)).toBeUndefined();
  });
});

describe('a design that the app made', () => {
  it.each<[string, unknown]>([
    ['the defaults', DEFAULT_BIN_PARAMS],
    ['the full example', FULL],
    ['a grid beside old dividers', { ...DEFAULT_BIN_PARAMS, dividers: { x: 1e7, y: 0 } }],
    ...EXAMPLE_DESIGNS.map(({ id, params }): [string, unknown] => [id, params]),
  ])('comes through as it migrates: %s', async (_name, params) => {
    expect(await stored(params)).toEqual(migrateParams(sent(params) as Partial<BinParams>));
  });

  it('keeps the units, the heights and the mesh files that only the app writes', () => {
    const { data: _data, outlines: _outlines, ...facts } = MESH;
    const params = {
      ...DEFAULT_BIN_PARAMS,
      height: 4.37,
      gridUnitMm: 10,
      heightUnitMm: 1.5,
      meshAssets: { pliers: { ...facts, hash: 'a'.repeat(64), bytes: 900 } },
    };
    expect(isStorable(params)).toBe(true);
    const badFile = { ...params.meshAssets.pliers, triangleCount: 'many' as unknown as number };
    expect(isStorable({ ...params, meshAssets: { pliers: badFile } })).toBe(false);
  });
});
