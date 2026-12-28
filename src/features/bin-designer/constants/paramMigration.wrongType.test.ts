import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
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

function forbiddenValues(params: Json, wrong: unknown): string[] {
  const migrated = parseDesignJSON(JSON.stringify({ ...example, params }), t).design?.params;
  if (migrated === undefined) return [];
  validate(migrated);
  return (validate.errors ?? [])
    .filter((error) => valueAt(migrated, error.instancePath) === wrong)
    .map((error) => `${error.instancePath}: ${error.message ?? ''}`);
}

describe('a design with a setting of the wrong type', () => {
  it('passes the example design through the schema', () => {
    expect(validate(migrateParams(example.params as MigrateInput))).toBe(true);
  });

  it('keeps no null that the schema does not permit', () => {
    const found = settingPaths(example.params).flatMap((path) =>
      forbiddenValues(withValue(example.params, path, null), null).map(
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
      forbiddenValues(withValue(example.params, path, 'abc'), 'abc').map(
        (error) => `${path.join('.')} → ${error}`
      )
    );
    expect(found).toEqual([]);
  });

  it.each(['x', 'y'] as const)('gives an absent textDefaults.offset.%s its default', (axis) => {
    const offset = axis === 'x' ? { y: 2 } : { x: 2 };
    const migrated = migrateParams({
      textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, offset },
    } as unknown as MigrateInput);
    expect(migrated.textDefaults.offset[axis]).toBe(DEFAULT_TEXT_STYLE_DEFAULTS.offset[axis]);
    expect(migrated.textDefaults.offset[axis === 'x' ? 'y' : 'x']).toBe(2);
  });
});
