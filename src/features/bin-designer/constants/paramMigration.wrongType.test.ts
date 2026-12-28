import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams } from '@/features/bin-designer/types';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types/text';
import { parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { testT as t } from '@/test/i18nTestUtils';
import { createValidators } from '../../../../scripts/schema/loadSchemas';

type MigrateInput = Parameters<typeof migrateParams>[0];
type Json = Record<string, unknown>;

const example = JSON.parse(
  readFileSync(join(process.cwd(), 'docs/schemas/examples/bin-design-full.json'), 'utf8')
) as { params: Json };

const { binParams: validate } = createValidators();

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function settingPaths(
  node: unknown,
  path: readonly (string | number)[] = []
): (string | number)[][] {
  if (Array.isArray(node)) {
    return node.flatMap((item, i) => (isRecord(item) ? settingPaths(item, [...path, i]) : []));
  }
  if (!isRecord(node)) return [];
  return Object.entries(node).flatMap(([key, value]) => [
    [...path, key],
    ...settingPaths(value, [...path, key]),
  ]);
}

function withValue(params: Json, path: readonly (string | number)[], value: unknown): Json {
  const copy = structuredClone(params);
  let node: unknown = copy;
  for (const key of path.slice(0, -1)) node = (node as Json)[key];
  (node as Json)[path[path.length - 1] as string] = value;
  return copy;
}

function valueAt(root: unknown, pointer: string): unknown {
  if (pointer === '') return root;
  return pointer
    .slice(1)
    .split('/')
    .reduce<unknown>((node, key) => (node as Json | undefined)?.[key], root);
}

const REFUSED_BY_IMPORT = new Set([
  'width',
  'depth',
  'height',
  'gridUnitMm',
  'heightUnitMm',
  'style',
  'base',
  'base.style',
  'compartments',
  'compartments.cols',
  'compartments.rows',
  'compartments.cells',
]);

function importErrors(params: Json, path: readonly (string | number)[]): string[] {
  const migrated = parseDesignJSON(JSON.stringify({ ...example, params }), t).design?.params;
  if (migrated === undefined) {
    return REFUSED_BY_IMPORT.has(path.join('.')) ? [] : ['the import refuses the design'];
  }
  validate(migrated);
  return (validate.errors ?? []).map((error) => `${error.instancePath}: ${error.message ?? ''}`);
}

function load(params: Json): BinParams {
  const design = parseDesignJSON(JSON.stringify({ ...example, params }), t).design;
  if (design === null) throw new Error('the import refuses the design');
  return design.params;
}

describe('a design with a setting of the wrong type', () => {
  it('passes the example design through the schema', () => {
    expect(validate(migrateParams(example.params as MigrateInput))).toBe(true);
  });

  it('keeps no null that the schema does not permit', () => {
    const found = settingPaths(example.params).flatMap((path) =>
      importErrors(withValue(example.params, path, null), path).map(
        (error) => `${path.join('.')} → ${error}`
      )
    );
    expect(found).toEqual([]);
  });

  it('keeps no text in a number setting', () => {
    const numbers = settingPaths(example.params).filter(
      (path) => typeof valueAt(example.params, `/${path.join('/')}`) === 'number'
    );
    const found = numbers.flatMap((path) =>
      importErrors(withValue(example.params, path, 'abc'), path).map(
        (error) => `${path.join('.')} → ${error}`
      )
    );
    expect(found).toEqual([]);
  });

  it('drops a null custom shape', () => {
    expect(load({ ...example.params, cellMask: null })).not.toHaveProperty('cellMask');
  });

  it('drops null moved dividers', () => {
    const compartments = { ...(example.params.compartments as Json), dividerOverrides: null };
    expect(load({ ...example.params, compartments }).compartments).not.toHaveProperty(
      'dividerOverrides'
    );
  });

  it('gives a handle side width that is text the handle width', () => {
    const handles = example.params.handles as Json;
    const front = { ...(handles.front as Json), enabled: true, width: 'abc' };
    expect(load({ ...example.params, handles: { ...handles, front } }).handles.front.width).toBe(
      DEFAULT_BIN_PARAMS.handles.front.width
    );
  });

  it('keeps a null handle side width', () => {
    const handles = example.params.handles as Json;
    const front = { ...(handles.front as Json), width: null };
    expect(
      load({ ...example.params, handles: { ...handles, front } }).handles.front.width
    ).toBeNull();
  });

  it.each([
    ['text case', 'textDefaults', 'textCase'],
    ['label tab color', 'featureColors', 'labelTab'],
    ['colors switch', 'featureColors', 'enabled'],
    ['wall cutouts switch', 'walls', 'enabled'],
    ['lid relief', 'lid', 'relieveInterior'],
  ])('reads a null %s as an absent one', (_label, group, key) => {
    const stored = { ...(example.params[group] as Json | undefined) };
    const { [key]: _removed, ...absent } = stored;
    expect(load({ ...example.params, [group]: { ...stored, [key]: null } })).toEqual(
      load({ ...example.params, [group]: absent })
    );
  });

  it.each(['x', 'y'] as const)('gives an absent textDefaults.offset.%s its default', (axis) => {
    const offset = axis === 'x' ? { y: 2 } : { x: 2 };
    const migrated = migrateParams({
      textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, offset },
    } as unknown as MigrateInput);
    expect(migrated.textDefaults.offset[axis]).toBe(DEFAULT_TEXT_STYLE_DEFAULTS.offset[axis]);
    expect(migrated.textDefaults.offset[axis === 'x' ? 'y' : 'x']).toBe(2);
  });

  it.each(['abc', null])('gives a taper side of %j the fallback 0', (left) => {
    const overhang = example.params.overhang as Json;
    const taper = { ...(overhang.taper as Json), left };
    const loaded = load({ ...example.params, overhang: { ...overhang, taper } }).overhang;
    expect(loaded?.taper).toEqual({ ...(overhang.taper as Json), left: 0 });
  });

  it.each(['abc', null, [1, 2], 5])('gives a textDefaults.offset of %j the default', (offset) => {
    const migrated = migrateParams({
      textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, offset },
    } as unknown as MigrateInput);
    expect(migrated.textDefaults.offset).toEqual(DEFAULT_TEXT_STYLE_DEFAULTS.offset);
  });
});
