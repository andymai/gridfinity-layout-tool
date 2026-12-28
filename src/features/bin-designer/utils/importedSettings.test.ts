import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { OBJECT_DEFS } from '@/features/bin-designer/utils/designRules';
import {
  withImportedTypes,
  withoutWrongTypes,
} from '@/features/bin-designer/utils/importedSettings';
import { BIN_SCHEMA_KEYS } from '@/shared/schema/binSchemaKeys';
import { testT as t } from '@/test/i18nTestUtils';
import { createValidators } from '../../../../scripts/schema/loadSchemas';

type Json = Record<string, unknown>;

const example = JSON.parse(
  readFileSync(join(process.cwd(), 'docs/schemas/examples/bin-design-full.json'), 'utf8')
) as { params: Json };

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
    const { params } = example;
    expect(JSON.stringify(withImportedTypes(params))).toBe(JSON.stringify(params));
  });

  it('leaves a setting that this version does not know as it is', () => {
    const next = { mode: null, size: 'auto', width: null };
    const params = {
      ...example.params,
      next,
      base: { ...(example.params.base as Json), next: null },
    };
    const loaded = load(params);
    expect(loaded.next).toEqual(next);
    expect((loaded.base as Json).next).toBeNull();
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
    // The import does not check a text style or the inside of a custom grid.
    const unchecked = ['label.textStyle', 'slotConfig.customGrid.'];
    expect(found.filter((at) => !unchecked.some((path) => at.startsWith(path)))).toEqual([]);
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

  it('keeps a text where only the default is "auto"', () => {
    const stored = { mode: 'fixed', size: 'abc' };
    expect(withoutWrongTypes(stored, { mode: 'auto', size: 'auto' }, { size: 'auto' })).toEqual({
      mode: 'fixed',
    });
  });
});
