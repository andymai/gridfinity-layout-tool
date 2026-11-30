import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareDesignChanges } from '@/agent/reader/designChanges';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { WALL_TEXT_SIDES } from '@/features/bin-designer/types/text';
import { SCHEMA_KEYS } from '@/shared/schema/keys';
import { OBJECT_DEFS, OPEN_MAPS, designRules } from './designRules';

type Schema = Record<string, unknown>;

const schema = JSON.parse(
  readFileSync(join(process.cwd(), 'public/schema/bin-design.schema.json'), 'utf8')
) as { $defs: Record<string, Schema> };

// Settings that a design change never sets: the cutout editor's, the panel's
// shapes, and maps of named entries.
const SKIPPED = [
  'cutouts',
  'lid.cutouts',
  'inserts',
  'cellMask',
  'compartments.dividerOverrides',
  'meshAssets',
  'cutoutGroupNames',
  'cutoutToolSets',
];

/** The `$defs` name of an object subschema, through `anyOf` or `oneOf`. */
function defOf(subschema: Schema): string | null {
  if (typeof subschema.$ref === 'string') {
    const name = subschema.$ref.split('/').at(-1) ?? '';
    return schema.$defs[name]?.properties === undefined ? null : name;
  }
  for (const key of ['anyOf', 'oneOf'] as const) {
    const options = subschema[key];
    if (!Array.isArray(options)) continue;
    for (const option of options as Schema[]) {
      const found = defOf(option);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * Each object path under BinParams, with `*` for a list item, and its `$defs`
 * name. A map of objects in the bin schema is keyed by wall side.
 */
function objectPaths(def: string, prefix: string, out: Map<string, string>): Map<string, string> {
  const properties = (schema.$defs[def].properties ?? {}) as Record<string, Schema>;
  for (const [key, subschema] of Object.entries(properties)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (SKIPPED.includes(path)) continue;
    const items = subschema.type === 'array' ? (subschema.items as Schema | undefined) : undefined;
    const entries = subschema.additionalProperties as Schema | undefined;
    const own = defOf(subschema);
    const item = items === undefined ? null : defOf(items);
    const entry = typeof entries === 'object' ? defOf(entries) : null;
    if (own !== null) objectPaths(own, path, out.set(path, own));
    else if (item !== null) objectPaths(item, `${path}.*`, out.set(`${path}.*`, item));
    else if (entry !== null) {
      for (const side of WALL_TEXT_SIDES) {
        objectPaths(entry, `${path}.${side}`, out.set(`${path}.${side}`, entry));
      }
    }
  }
  return out;
}

/** The maps inside the object settings: keys that hold entries, such as wall sides, not settings. */
function mapPaths(objects: ReadonlyMap<string, string>): string[] {
  return [...objects].flatMap(([path, def]) =>
    Object.entries((schema.$defs[def].properties ?? {}) as Record<string, Schema>)
      .filter(
        ([, subschema]) => 'additionalProperties' in subschema || 'propertyNames' in subschema
      )
      .map(([key]) => `${path}.${key}`)
  );
}

const rules = designRules({ defaults: () => ({ ...DEFAULT_BIN_PARAMS }), t: (key) => key });

describe('designRules keys', () => {
  const paths = [...objectPaths('BinParams', '', new Map())];

  it('names each object setting of the bin design schema, and no other path', () => {
    expect([...OBJECT_DEFS.keys()].sort()).toEqual(paths.map(([path]) => path).sort());
  });

  it.each(paths)('%s holds the keys of %s', (path, def) => {
    const keys = rules.keys(path.replaceAll('*', '0'));
    expect(keys).toEqual((SCHEMA_KEYS as Record<string, readonly string[]>)[def]);
  });

  it('takes any key in a map, such as the lip colors, and names each map of the schema', () => {
    expect(rules.keys('featureColors.lip.cells')).toBeNull();
    expect([...OPEN_MAPS].sort()).toEqual(mapPaths(new Map(paths)).sort());
  });

  it('holds a plain value or a list in each other key of an object setting', () => {
    expect(rules.keys('label.textStyle.font')).toBe('value');
    expect(rules.keys('compartments.stash')).toBe('value');
    expect(rules.keys('width')).toBeNull();
  });
});

describe('a design change with a key that its setting does not have', () => {
  const open = rules.migrate({ ...DEFAULT_BIN_PARAMS });
  const reason = (path: string, value: unknown): unknown => {
    const prepared = prepareDesignChanges(
      open,
      { summary: 'Change it', target: 'open', set: [{ path, value }] },
      rules
    );
    return prepared.kind === 'refused' && prepared.data.outcome === 'refused'
      ? prepared.data.reason
      : prepared.kind;
  };

  it('refuses the key deep inside an object or a list item', () => {
    expect(reason('label', { ...(open.label as object), textStyle: { bogus: 1 } })).toBe(
      'label.textStyle.bogus is not a bin design setting.'
    );
    expect(reason('label.textStyle', { offset: { x: 0, y: 0, z: 1 } })).toBe(
      'label.textStyle.offset.z is not a bin design setting.'
    );
    expect(reason('compartments.stash', [{ w: 1, h: 1, bogus: 1 }])).toBe(
      'compartments.stash.0.bogus is not a bin design setting.'
    );
    expect(reason('label.textStyle', [{ notASetting: 1 }])).toBe(
      'label.textStyle holds an object of settings.'
    );
    expect(reason('label.textStyle.font.notASetting', 1)).toBe(
      'label.textStyle.font holds a single value or a list, so a path cannot go inside it.'
    );
    expect(reason('label.textStyle', { font: { notASetting: 1 } })).toBe(
      'label.textStyle.font holds a single value or a list, not an object.'
    );
    expect(reason('surfaceText.wallStyles.front', { depth: 1, bogus: 1 })).toBe(
      'surfaceText.wallStyles.front.bogus is not a bin design setting.'
    );
  });
});
