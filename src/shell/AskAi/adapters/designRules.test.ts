import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCHEMA_KEYS } from '@/shared/schema/keys';
import { designRules } from './designRules';

type Schema = Record<string, unknown>;

const document = JSON.parse(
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
function defOf(schema: Schema): string | null {
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.split('/').at(-1) ?? '';
    return document.$defs[name]?.properties === undefined ? null : name;
  }
  for (const key of ['anyOf', 'oneOf'] as const) {
    const options = schema[key];
    if (!Array.isArray(options)) continue;
    for (const option of options as Schema[]) {
      const found = defOf(option);
      if (found !== null) return found;
    }
  }
  return null;
}

/** Each object path under BinParams, with `*` for a list item, and its `$defs` name. */
function objectPaths(def: string, prefix: string, out: Map<string, string>): Map<string, string> {
  const properties = (document.$defs[def].properties ?? {}) as Record<string, Schema>;
  for (const [key, schema] of Object.entries(properties)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (SKIPPED.includes(path)) continue;
    const items = schema.type === 'array' ? (schema.items as Schema | undefined) : undefined;
    const item = items === undefined ? null : defOf(items);
    const own = defOf(schema);
    if (own !== null) objectPaths(own, path, out.set(path, own));
    else if (item !== null) objectPaths(item, `${path}.*`, out.set(`${path}.*`, item));
  }
  return out;
}

describe('designRules keys', () => {
  const rules = designRules({ defaults: () => ({}), t: (key) => key });
  const paths = [...objectPaths('BinParams', '', new Map())];

  it('covers each object setting of the bin design schema', () => {
    expect(paths.length).toBeGreaterThan(40);
  });

  it.each(paths)('%s holds the keys of %s', (path, def) => {
    const keys = rules.keys(path.replaceAll('*', '0'));
    expect(keys).toEqual((SCHEMA_KEYS as Record<string, readonly string[]>)[def]);
  });

  it('takes any key in a map, such as the lip colors', () => {
    expect(rules.keys('featureColors.lip.cells')).toBeNull();
  });
});
