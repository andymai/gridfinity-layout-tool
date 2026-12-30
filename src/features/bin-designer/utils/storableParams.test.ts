import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import designSchema from '../../../../public/schema/bin-design.schema.json';
import { createValidators } from '../../../../scripts/schema/loadSchemas';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { migrateParams } from '../constants/paramMigration';
import { EXAMPLE_DESIGNS } from '../data/examples';
import { designStoreAdapter } from '../storage/designStoreAdapter';
import type { BinParams } from '../types';
import { isStorable, toBuildable } from '@/features/bin-designer/utils/storableParams';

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

/** What the pen tool stores for three clicks on one line. */
const FLAT_PATH = {
  ...createDefaultCutout('flat', 'path', 10, 20, 30, 0),
  path: [10, 25, 40].map((x) => ({ x, y: 20, handleIn: null, handleOut: null, symmetric: false })),
};
const LABEL = DEFAULT_BIN_PARAMS.label;
const TAPER = { enabled: true, profile: 'chamfer', left: 0, right: 0, front: 0, back: 0 };
const gridOf = (cols: number) => ({ cols, rows: 1, cells: Array.from({ length: cols }, () => 0) });
const withId = (id: number) => ({ cols: 2, rows: 1, thickness: 1.2, cells: [0, id] });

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
    ['a wall taper with a text', { overhang: { taper: { ...TAPER, bandHeight: '8' } } }],
    ['a slot pitch under the limit', { slotConfig: { x: { enabled: true, pitch: 9 } } }],
    ['too few cells', { compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 12 } }],
    ['a side longer than the limit', { width: 51 }],
    ['a height of zero', { height: 0 }],
    ['a compartment id over the limit', { compartments: withId(10_000) }],
    ['an id over the limit in a custom grid', { slotConfig: { customGrid: withId(10_000) } }],
    ['too many old dividers', { compartments: undefined, dividers: { x: 12, y: 0 } }],
    ['a custom grid that is too large', { slotConfig: { customGrid: gridOf(13) } }],
    ['a grid unit under the limit', { gridUnitMm: 0.5 }],
    ['a label tab over its width', { label: { ...LABEL, enabled: true, width: 101 } }],
    ['a cutout with a negative width', { cutouts: [{ ...FLAT_PATH, width: -1 }] }],
    ['a cutout with no depth', { cutouts: [{ ...FLAT_PATH, depth: undefined }] }],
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
    ['a grid beside old dividers', { ...DEFAULT_BIN_PARAMS, dividers: { x: 40, y: 0 } }],
    ...EXAMPLE_DESIGNS.map(({ id, params }): [string, unknown] => [id, params]),
  ])('comes through as it migrates: %s', async (_name, params) => {
    expect(await stored(params)).toEqual(migrateParams(sent(params) as Partial<BinParams>));
  });

  const RIM = { left: 84, right: 84, front: 84, back: 84 };
  const LOW_SOLID = {
    height: 2,
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutoutConfig: { topOffset: 14 },
    cutouts: [{ ...FLAT_PATH, cutDepth: 0, depthMode: 'through' }],
  };
  it.each<[string, Partial<BinParams> | Json]>([
    ['a flat path', { cutouts: [FLAT_PATH] }],
    ['a flat path in the lid', { lid: { ...DEFAULT_BIN_PARAMS.lid, cutouts: [FLAT_PATH] } }],
    ['a flat raised shape', { raisedShapes: [FLAT_PATH] }],
    ['a pocket to the floor of a low solid bin', LOW_SOLID],
    ['a rim that is an overhang and a flare', { overhang: RIM }],
    ['a label tab in a low bin', { height: 2, label: { ...LABEL, enabled: true, height: 8.55 } }],
    ['the highest compartment id', { compartments: withId(9_999) }],
    ['a bin of a large layout', { width: 40, depth: 40 }],
    ['a label tab in the tallest bin', { label: { ...LABEL, height: 2600 } }],
    ['a wide label tab that is off', { label: { ...LABEL, enabled: false, width: 101 } }],
    ['a short colour', { knifeRest: { enabled: true, style: 'companion', color: '#222' } }],
    ['the styles of older versions', { style: 'lite' }],
  ])('comes through also when the schema is stricter: %s', async (_name, change) => {
    const params = { ...DEFAULT_BIN_PARAMS, ...change };
    expect(await stored(params)).toEqual(migrateParams(sent(params) as Partial<BinParams>));
  });

  it.each<[string, Json]>([
    ['complete', {}],
    ['without a part that it completes', { label: { ...LABEL, textStyle: { offset: { x: 2 } } } }],
  ])('is built with the widest overhang of the padding: %s', (_name, change) => {
    const overhang = { left: 100, right: 0, front: 0, back: 0 };
    const design = { ...DEFAULT_BIN_PARAMS, ...change, overhang } as BinParams;
    expect(toBuildable(design)?.overhang).toEqual(overhang);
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

it('knows each keyword of the schema, so that a new one gets a decision', () => {
  const counted =
    '$ref type const enum anyOf oneOf minimum exclusiveMinimum maximum maxLength maxItems pattern ' +
    'items required propertyNames properties additionalProperties';
  const notCounted =
    'description default format x-constant multipleOf minLength minItems uniqueItems';
  const found = new Set<string>();
  const walk = (schema: unknown): void => {
    if (typeof schema !== 'object' || schema === null) return;
    for (const [keyword, rule] of Object.entries(schema)) {
      found.add(keyword);
      if (keyword === 'properties') Object.values(rule as Json).forEach(walk);
      else if (/^(anyOf|oneOf|items|propertyNames|additionalProperties)$/.test(keyword)) {
        [rule].flat().forEach(walk);
      }
    }
  };
  Object.values(designSchema.$defs).forEach(walk);
  const known = `${counted} ${notCounted}`.split(' ');
  expect([...found].filter((keyword) => !known.includes(keyword))).toEqual([]);
});
