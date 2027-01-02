import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import { settingsOf } from '@/agent/changes/designSummary';
import { DESIGN_TEXT_PATHS } from '@/agent/contract';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FEATURE_COLOR_CONFIG,
} from '@/features/bin-designer/constants/defaults';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { paramsWithStyle } from './paramWrite';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { cutoutWallHeightMm, maxCutoutTopOffsetMm } from '@/shared/utils/cutoutFill';
import { makeUniformLipCells } from '@/features/bin-designer/types/featureColors';
import { WALL_TEXT_SIDES } from '@/features/bin-designer/types/text';
import { WALL_PATTERN_TYPES } from '@/shared/constants/wallPatterns';
import { SCHEMA_KEYS } from '@/shared/schema/keys';
import { LIST_FIELDS, OBJECT_DEFS, OPEN_MAPS, OR_VALUE, designRules } from './designRules';

type Schema = Record<string, unknown>;
type Settings = Record<string, unknown>;

const schema = JSON.parse(
  readFileSync(join(process.cwd(), 'public/schema/bin-design.schema.json'), 'utf8')
) as { $defs: Record<string, Schema> };

// Settings that a design change never sets: the cutout editor's, the panel's
// shapes, and maps of named entries.
const SKIPPED = [
  'cutouts',
  'lid.cutouts',
  'raisedShapes',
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

/** The kinds of value that a subschema takes, through `$ref`, `anyOf` and `oneOf`. */
function kindsOf(subschema: Schema): Set<string> {
  const kinds = new Set<string>();
  if (typeof subschema.$ref === 'string') kinds.add(defOf(subschema) === null ? 'value' : 'object');
  const type = subschema.type;
  for (const name of Array.isArray(type) ? type : type === undefined ? [] : [type]) {
    if (name !== 'null') kinds.add(name === 'array' || name === 'object' ? name : 'value');
  }
  if (Array.isArray(subschema.enum)) kinds.add('value');
  for (const key of ['anyOf', 'oneOf'] as const) {
    const options = subschema[key];
    if (Array.isArray(options))
      for (const option of options as Schema[]) kindsOf(option).forEach((kind) => kinds.add(kind));
  }
  return kinds;
}

/** Whether a subschema takes null. */
function takesNull(subschema: Schema): boolean {
  const type = subschema.type;
  if (type === 'null' || (Array.isArray(type) && type.includes('null'))) return true;
  if (Array.isArray(subschema.enum) && subschema.enum.includes(null)) return true;
  return (['anyOf', 'oneOf'] as const).some(
    (key) => Array.isArray(subschema[key]) && (subschema[key] as Schema[]).some(takesNull)
  );
}

/** The keys of each object setting, with their subschemas, as `[path, subschema]`. */
function keysUnder(objects: ReadonlyMap<string, string>): [string, Schema][] {
  return [...objects].flatMap(([path, def]) =>
    Object.entries((schema.$defs[def].properties ?? {}) as Record<string, Schema>)
      .map(([key, subschema]): [string, Schema] => [`${path}.${key}`, subschema])
      .filter(([key]) => !SKIPPED.includes(key))
  );
}

const rules = designRules({ defaults: () => ({ ...DEFAULT_BIN_PARAMS }), t: (key) => key });

describe('a cutout fill held from the floor', () => {
  const floor = {
    ...DEFAULT_BIN_PARAMS,
    cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, fillReference: 'floor', topOffset: 5 },
  } as unknown as Record<string, unknown>;
  const change = (set: { path: string; value: unknown }[], open = floor) =>
    prepareDesignChanges(open, { summary: 'Fill', target: 'open', set }, rules);
  const taller = DEFAULT_BIN_PARAMS.height + 2;

  it('takes a fill that the change names, alone or with a new height, as the fill control writes it', () => {
    expect(change([{ path: 'cutoutConfig.topOffset', value: 3 }])).toMatchObject({
      kind: 'preview',
      params: { cutoutConfig: { topOffset: 3 } },
    });
    expect(
      change([
        { path: 'height', value: taller },
        { path: 'cutoutConfig.topOffset', value: 5 },
      ])
    ).toMatchObject({
      kind: 'preview',
      params: { height: taller, cutoutConfig: { topOffset: 5 } },
    });
    // A new height alone holds the fill height, as the store does: two units of 7 mm.
    expect(change([{ path: 'height', value: taller }])).toMatchObject({
      kind: 'preview',
      params: { cutoutConfig: { topOffset: 19 } },
    });
  });

  it.each([
    ['floor', floor],
    [
      'rim',
      {
        ...floor,
        cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, fillReference: 'rim', topOffset: 5 },
      },
    ],
  ])(
    'keeps a named fill in the range of the fill control, on a fill held from the %s',
    (_, open) => {
      const wall = cutoutWallHeightMm(DEFAULT_BIN_PARAMS);
      const max = maxCutoutTopOffsetMm(wall);
      const past = change([{ path: 'cutoutConfig.topOffset', value: wall + 10 }], open);
      expect(past).toMatchObject({
        kind: 'refused',
        data: {
          path: 'cutoutConfig.topOffset',
          reason: expect.stringContaining(`would write ${max} here`),
        },
      });
      // The advice holds: the largest fill that the control takes goes in.
      expect(change([{ path: 'cutoutConfig.topOffset', value: max }], open)).toMatchObject({
        kind: 'preview',
        params: { cutoutConfig: { topOffset: max } },
      });
    }
  );

  it('holds the fill when a whole cutoutConfig repeats it, and the later call that the refusal names keeps it', () => {
    const config = floor.cutoutConfig as object;
    const whole = { path: 'cutoutConfig', value: config };
    const refused = change([{ path: 'height', value: taller }, whole]);
    expect(refused).toMatchObject({
      kind: 'refused',
      data: {
        path: 'cutoutConfig',
        reason: expect.stringContaining('Make this change in a later call'),
      },
    });
    const first = change([{ path: 'height', value: taller }]);
    if (first.kind !== 'preview') throw new Error(JSON.stringify(first));
    expect(change([whole], first.params)).toMatchObject({
      kind: 'preview',
      params: { height: taller, cutoutConfig: { topOffset: 5 } },
    });
  });
});

describe('the text settings', () => {
  const plain = DEFAULT_BIN_PARAMS as unknown as Record<string, unknown>;
  const change = (set: { path: string; value: unknown }[], open: Settings | null = plain) =>
    prepareDesignChanges(
      open,
      { summary: 'Text', target: open === null ? 'new' : 'open', name: 'Text', set },
      rules
    );
  const cols = (value: number) => ({ path: 'compartments.cols', value });
  const texts = (value: unknown) => ({ path: 'compartments.compartmentTexts', value });
  const tabs = { path: 'label.enabled', value: true };
  const twoWithTexts = (): Settings => {
    const first = change([cols(2), tabs, texts(['A', 'B'])]);
    if (first.kind !== 'preview') throw new Error(JSON.stringify(first));
    return first.params;
  };

  it.each([
    ['the open design', plain],
    ['a new design', null],
  ])('sets a new grid and its captions in one call, by compartment id, on %s', (_, open) => {
    expect(change([cols(2), tabs, texts(['LEFT', 'RIGHT'])], open)).toMatchObject({
      kind: 'preview',
      params: { compartments: { cells: [0, 1], compartmentTexts: ['LEFT', 'RIGHT'] } },
    });
  });

  it('carries the captions by position to a new grid when the change names none', () => {
    expect(change([cols(3)], twoWithTexts())).toMatchObject({
      kind: 'preview',
      params: { compartments: { cells: [0, 1, 2], compartmentTexts: ['A', 'B', ''] } },
    });
  });

  it('clears the captions with a new grid when the change sets them null', () => {
    const cleared = change([cols(3), texts(null)], twoWithTexts());
    if (cleared.kind !== 'preview') throw new Error(JSON.stringify(cleared));
    expect(cleared.params.compartments).not.toHaveProperty('compartmentTexts');
  });

  it('names a later call for one caption by index with a new grid, and that call goes through', () => {
    const one = { path: 'compartments.compartmentTexts.2', value: 'C' };
    expect(change([cols(3), one], twoWithTexts())).toMatchObject({
      kind: 'refused',
      data: { path: one.path, reason: expect.stringContaining('Make this change in a later call') },
    });
    const grid = change([cols(3)], twoWithTexts());
    if (grid.kind !== 'preview') throw new Error(JSON.stringify(grid));
    expect(change([one], grid.params)).toMatchObject({
      kind: 'preview',
      params: { compartments: { compartmentTexts: ['A', 'B', 'C'] } },
    });
  });

  it('refuses more captions than the new grid has compartments', () => {
    expect(change([cols(2), tabs, texts(['A', 'B', 'C'])])).toMatchObject({ kind: 'refused' });
  });

  it.each(DESIGN_TEXT_PATHS.map((path) => [path]))(
    'prepares %s, which the design tool names, on a design with tabs and a lid',
    (path) => {
      const text = path.endsWith('Texts') ? ['A', 'B'] : 'Screws';
      const value = path.endsWith('FromBin') ? true : text;
      const open = {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 2, cells: [0, 1, 2, 3] },
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      } as unknown as Settings;
      const prepared = change([{ path, value }], open);
      if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
      expect(prepared.changes).toEqual([expect.objectContaining({ path, to: value })]);
    }
  );
});

describe('a setting that takes values of two kinds', () => {
  const change = (group: string, held: unknown, set: { path: string; value: unknown }[]) => {
    const defaults = DEFAULT_BIN_PARAMS as unknown as Record<string, object>;
    const open = { ...defaults, [group]: { ...defaults[group], ...(held as object) } };
    return prepareDesignChanges(open, { summary: 'Kinds', target: 'open', set }, rules);
  };
  const BLUE = '#336699';
  const grid = (color: string, counts = { corners: 1, bands: 1 }) => ({
    ...counts,
    cells: makeUniformLipCells(color),
  });
  const twoTone = {
    corners: 1,
    bands: 2,
    cells: { ...makeUniformLipCells('#ffffff'), 'lip:frontLeft:1': '#000000' },
  };

  it.each([
    ['scoop.radius', 'auto', 12],
    ['scoop.radius', 12, 'auto'],
    ['dividerPieces.height', 'auto', 18],
    ['dividerPieces.height', 18, 'auto'],
    ['compartments.dividerHeight', 'auto', 15],
    ['compartments.dividerHeight', 15, 'auto'],
    ['featureColors.lip', BLUE, twoTone],
    ['featureColors.lidLip', BLUE, twoTone],
  ])('takes %s from %j to %j', (path, held, value) => {
    const [group, key] = path.split('.');
    expect(change(group, { [key]: held }, [{ path, value }])).toMatchObject({
      kind: 'preview',
      params: { [group]: { [key]: value } },
    });
  });

  it.each(['lip', 'lidLip'])(
    'takes one color for the grid of featureColors.%s, as the grid that the designer stores',
    (key) => {
      const path = `featureColors.${key}`;
      const prepared = change('featureColors', { [key]: twoTone }, [{ path, value: BLUE }]);
      if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
      expect(prepared.changes).toEqual([{ path, from: twoTone, to: grid(BLUE) }]);
    }
  );

  it('takes the color of the lid for its lip, which takes the own color of the lip away', () => {
    const lid = DEFAULT_BIN_PARAMS.featureColors.lid;
    const prepared = change('featureColors', { lidLip: twoTone }, [
      { path: 'featureColors.lidLip', value: lid },
    ]);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    expect(prepared.params.featureColors).not.toHaveProperty('lidLip');
  });

  it('refuses a color that is no color, for a lip as for a zone', () => {
    for (const path of ['featureColors.lip', 'featureColors.lidLip', 'featureColors.body']) {
      expect(change('featureColors', {}, [{ path, value: 'red' }])).toMatchObject({
        kind: 'refused',
        data: { path, reason: expect.stringContaining('a color such as #336699') },
      });
    }
  });

  it.each([
    ['scoop.radius', 'large'],
    ['scoop.radius', '12'],
    ['scoop.radius', true],
    ['scoop.radius', [12]],
    ['scoop.radius', { mm: 12 }],
    ['scoop', { enabled: true, radius: { mm: 12 } }],
    ['scoop', { enabled: true, radius: null }],
    ['dividerPieces.height', 'full'],
    ['compartments.dividerHeight', 'full'],
    ['compartments.dividerHeight', false],
    ['featureColors.lip', 5],
    ['featureColors.lip', [BLUE]],
    ['featureColors.lidLip', { corners: 3, bands: 1, cells: {} }],
    ['featureColors.lidLip.cells', { 'lip:frontLeft:0': 5 }],
    ['compartments.drawnUnitCells', [null]],
    ['compartments.floorRaises', ['5']],
    ['compartments.floorRaises', { 0: 5 }],
    ['surfaceText.walls.front', 5],
    ['surfaceText.walls', { front: null }],
    ['labelList', 'Bits'],
    ['labelList', [['Bits', 5]]],
    ['width', '3'],
    ['splitToFitBed', 'yes'],
  ])('refuses %s as %j, with the setting named', (path, value) => {
    const prepared = change('scoop', {}, [{ path, value }]);
    expect(prepared).toMatchObject({ kind: 'refused', data: { path } });
  });
});

describe('a raised compartment floor', () => {
  const two = {
    ...DEFAULT_BIN_PARAMS,
    height: 6,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
  };
  const held = { ...two, compartments: { ...two.compartments, floorRaises: [5, 8] } };

  // The form that the design tool names, with 0 for a floor that stays down.
  it.each([
    ['with no raise yet', two],
    ['with raises already', held],
  ])('takes a list of mm by compartment id, on a bin %s', (_, open) => {
    const set = [{ path: 'compartments.floorRaises', value: [20, 0] }];
    const prepared = prepareDesignChanges(
      open,
      { summary: 'Fill to 20 mm', target: 'open', set },
      rules
    );
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    expect(prepared.changes).toEqual([
      expect.objectContaining({ path: 'compartments.floorRaises', to: [20, 0] }),
    ]);
  });
});

describe('a change of style', () => {
  const solid = migrateParams(
    paramsWithStyle({ ...DEFAULT_BIN_PARAMS }, 'solid')
  ) as unknown as Record<string, unknown>;
  const change = (value: string, open = solid) =>
    prepareDesignChanges(
      open,
      { summary: 'Style', target: 'open', set: [{ path: 'style', value }] },
      rules
    );

  it.each(['standard', 'slotted'])(
    'turns a solid design %s, with base.solid off as the style picker writes it',
    (style) => {
      expect(solid).toMatchObject({ style: 'solid', base: { solid: true } });
      const prepared = change(style);
      if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
      expect(prepared.params).toMatchObject({ style, base: { solid: false } });
      expect(prepared.changes).toEqual(
        expect.arrayContaining([
          { path: 'style', from: 'solid', to: style },
          { path: 'base.solid', from: true, to: false },
        ])
      );
    }
  );

  it('makes a wall thick enough for a texture that the change turns on', () => {
    const open = settingsOf(DEFAULT_BIN_PARAMS).settings;
    const run = (...set: { path: string; value: unknown }[]) => {
      const prepared = prepareDesignChanges(
        open,
        { summary: 'Texture', target: 'open', set },
        rules
      );
      if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
      return prepared;
    };
    const texture = { path: 'wallTexture', value: { pattern: 'ribs' } };
    const raised = run(texture);
    expect(raised.params.wallThickness).toBe(2);
    expect(raised.patch).toMatchObject({ wallThickness: 2 });
    expect(raised.changes).toContainEqual({ path: 'wallThickness', from: 1.2, to: 2 });
    for (const value of [1.2, 1.6]) {
      expect(run(texture, { path: 'wallThickness', value }).params.wallThickness).toBe(value);
    }
  });

  it.each([
    ['slanted', { ...DEFAULT_BIN_PARAMS, slant: { angleDeg: 20, side: 'front' as const } }],
    ['solid', paramsWithStyle({ ...DEFAULT_BIN_PARAMS }, 'solid')],
  ])('gives that band the height of a new one on a %s bin, which has no level floor', (_, bin) => {
    const band = { enabled: true, color: '#333333', heightMode: 'floor' };
    const prepared = prepareDesignChanges(
      settingsOf(bin).settings,
      {
        summary: 'Band',
        target: 'open',
        set: [{ path: 'featureColors.bottomAccent', value: band }],
      },
      rules
    );
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    const colors = prepared.params.featureColors as Record<string, unknown>;
    expect(colors.bottomAccent).toEqual({
      ...band,
      heightMm: DEFAULT_FEATURE_COLOR_CONFIG.topAccent.heightMm,
    });
  });

  it('takes a bottom band that ends at the floor with no height, and works out the height', () => {
    const band = { enabled: true, color: '#333333', heightMode: 'floor' };
    const prepared = prepareDesignChanges(
      settingsOf(DEFAULT_BIN_PARAMS).settings,
      {
        summary: 'Band',
        target: 'open',
        set: [{ path: 'featureColors.bottomAccent', value: band }],
      },
      rules
    );
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    const colors = prepared.params.featureColors as Record<string, unknown>;
    expect(colors.bottomAccent).toEqual({ ...band, heightMm: 7 });
  });

  it('keeps the pockets of a solid design that turns standard', () => {
    const open = { ...solid, cutouts: [createDefaultCutout('p', 'rectangle', 5, 5, 10, 10)] };
    const prepared = change('standard', open);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    expect(prepared.params.cutouts).toEqual(open.cutouts);
  });
});

describe('the units that the open layout sets', () => {
  const open = DEFAULT_BIN_PARAMS as unknown as Record<string, unknown>;
  const change = (set: { path: string; value: unknown }[]) =>
    prepareDesignChanges(open, { summary: 'Units', target: 'open', set }, rules);

  it.each([
    ['gridUnitMm', 50],
    ['heightUnitMm', 25],
    ['magnetAnchor', 'center'],
    ['base.lowProfile', true],
  ])('refuses %s and names the layout setting that changes it', (path, value) => {
    expect(change([{ path, value }])).toMatchObject({
      kind: 'refused',
      data: { path, reason: expect.stringContaining("the layout's") },
    });
  });

  it('refuses a whole base that moves the low-profile base, and takes one that keeps it', () => {
    const base = DEFAULT_BIN_PARAMS.base;
    expect(change([{ path: 'base', value: { ...base, lowProfile: true } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'base.lowProfile' },
    });
    expect(change([{ path: 'base.solid', value: true }])).toMatchObject({ kind: 'preview' });
    expect(change([{ path: 'base', value: { ...base, solid: true } }])).toMatchObject({
      kind: 'preview',
    });
  });
});

describe('designRules shapes', () => {
  const paths = [...objectPaths('BinParams', '', new Map())];
  const keys = keysUnder(new Map(paths));
  const sorted = (list: Iterable<string>): string[] => [...list].sort();

  it('names each object setting of the bin design schema, and no other path', () => {
    expect(sorted(OBJECT_DEFS.keys())).toEqual(sorted(paths.map(([path]) => path)));
  });

  it.each(paths)('%s holds the keys of %s', (path, def) => {
    expect(rules.shape(path.replaceAll('*', '0'))).toMatchObject({
      kind: 'object',
      keys: (SCHEMA_KEYS as Record<string, readonly string[]>)[def],
    });
  });

  it('names each map, each list and each setting that also takes a plain value', () => {
    const maps = keys.filter(([, sub]) => 'additionalProperties' in sub || 'propertyNames' in sub);
    const lists = keys.filter(([, sub]) => kindsOf(sub).has('array'));
    const either = paths.filter(([path]) => {
      const parent = path.slice(0, path.lastIndexOf('.'));
      const key = path.slice(path.lastIndexOf('.') + 1);
      const owner = parent === '' ? 'BinParams' : OBJECT_DEFS.get(parent);
      const sub = (schema.$defs[owner ?? '']?.properties as Record<string, Schema> | undefined)?.[
        key
      ];
      return sub !== undefined && kindsOf(sub).has('value');
    });
    expect(sorted(OPEN_MAPS)).toEqual(sorted(maps.map(([path]) => path)));
    expect(sorted(LIST_FIELDS)).toEqual(sorted(lists.map(([path]) => path)));
    expect(sorted(OR_VALUE)).toEqual(sorted(either.map(([path]) => path)));
  });

  it.each(paths)('%s takes null in the keys that %s marks nullable', (path, def) => {
    const nullable = Object.entries((schema.$defs[def].properties ?? {}) as Record<string, Schema>)
      .filter(([, sub]) => takesNull(sub))
      .map(([key]) => key);
    expect(rules.shape(path.replaceAll('*', '0'))).toMatchObject({ nullable: sorted(nullable) });
  });

  it('holds a plain value in each other key of an object setting, and in each list item', () => {
    expect(rules.shape('featureColors.lip.cells')).toBeNull();
    expect(rules.shape('label.textStyle.font')).toEqual({ kind: 'value' });
    expect(rules.shape('label.rowTexts')).toEqual({ kind: 'list' });
    expect(rules.shape('label.rowTexts.0')).toEqual({ kind: 'value' });
    expect(rules.shape('compartments.stash.0')).toMatchObject({ kind: 'object' });
    expect(rules.shape('width')).toBeNull();
  });
});

describe('a design change with a key that its setting does not have', () => {
  const open = rules.migrate({ ...DEFAULT_BIN_PARAMS });
  const reason = (path: string, value: unknown, design = open): unknown => {
    const prepared = prepareDesignChanges(
      design,
      { summary: 'Change it', target: 'open', set: [{ path, value }] },
      rules
    );
    return prepared.kind === 'refused' && prepared.data.outcome === 'refused'
      ? prepared.data.reason
      : prepared.kind;
  };

  it('refuses the key deep inside an object or a list item', () => {
    expect(reason('label', { ...(open.label as object), textStyle: { bogus: 1 } })).toMatch(
      /^label\.textStyle\.bogus is not a bin design setting\. label\.textStyle takes font, mode, /
    );
    expect(reason('label.textStyle', { offset: { x: 0, y: 0, z: 1 } })).toBe(
      'label.textStyle.offset.z is not a bin design setting. label.textStyle.offset takes x, y.'
    );
    expect(reason('compartments.stash', [{ w: 1, h: 1, bogus: 1 }])).toBe(
      'compartments.stash.0.bogus is not a bin design setting. compartments.stash.0 takes w, h, cells, label.'
    );
    expect(reason('surfaceText.wallStyles.front', { depth: 1, bogus: 1 })).toMatch(
      /^surfaceText\.wallStyles\.front\.bogus is not a bin design setting\. surfaceText\.wallStyles\.front takes font, /
    );
  });

  it('refuses a value of the wrong kind, and a path inside a plain value', () => {
    expect(reason('label.textStyle', [{ notASetting: 1 }])).toBe(
      'label.textStyle holds an object of settings.'
    );
    expect(reason('label.textStyle.font.notASetting', 1)).toBe(
      'label.textStyle.font holds a single value, so a path cannot go inside it.'
    );
    expect(reason('label.textStyle', { font: { notASetting: 1 } })).toBe(
      'label.textStyle.font holds a single value, not a list or an object.'
    );
    expect(reason('label.textStyle', { font: [{ notASetting: 1 }] })).toBe(
      'label.textStyle.font holds a single value, not a list or an object.'
    );
    expect(reason('label.textStyle.font', [{ notASetting: 1 }])).toBe(
      'label.textStyle.font holds a single value, not a list or an object.'
    );
    expect(reason('label.rowTexts', 'Front')).toBe('label.rowTexts holds a list.');
    expect(reason('label.textStyle', { font: null })).toBe('label.textStyle.font takes no null.');
  });

  it.each([
    ['interiorFillet', 3, 'interiorFilletMm'],
    ['interiorFillet.enabled', true, 'interiorFilletMm'],
    ['base.interiorFillet', 3, 'interiorFilletMm'],
    ['fillet.enabled', true, 'base.rimFillet'],
    ['scoopRadius', 12, 'scoop.radius'],
    ['labelEnabled', true, 'label.enabled'],
    ['lid.hinged', true, 'lid.hinge'],
    ['walls.front.depthMM', 5, 'walls.front.depthMm'],
  ])('names the nearest settings for %s', (path, value, nearest) => {
    expect(reason(path, value)).toMatch(
      new RegExp(`is not a bin design setting\\. Nearest: ${nearest.replaceAll('.', '\\.')}[,.]`)
    );
  });

  it('lists what an object takes when no setting is near, and no setting that the tool refuses', () => {
    expect(reason('scoop.size', 12)).toBe(
      'scoop.size is not a bin design setting. scoop takes enabled, side, sides, radius, run, style, autoMaxHeight.'
    );
    expect(reason('compartments.qqq', 1)).not.toMatch(/ cells|labelIcons/);
    expect(reason('drawer', 1)).toBe('drawer is not a bin design setting.');
  });

  it.each([
    ['lid.attachment', 'hinged', 'friction, clickRails, magnetic, slide, hinge'],
    ['style', 'hollow', 'standard, slotted, solid'],
    ['base.lipTip', 'rounded', 'sharp, round, chamfer, flat'],
  ])('names the words that %s takes for %j', (path, value, words) => {
    expect(reason(path, value)).toBe(`${path} takes one of ${words}.`);
  });

  it('leaves the lid cutouts to the cutout editor: a whole lid keeps them, and changes none', () => {
    const cutout = {
      id: 'c1',
      shape: 'rectangle',
      x: 10,
      y: 10,
      width: 20,
      depth: 20,
      cutDepth: 2,
    };
    const design = rules.migrate({
      ...DEFAULT_BIN_PARAMS,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, cutouts: [cutout] },
    });
    // As the model sends it: JSON, with no undefined values.
    const lid = JSON.parse(JSON.stringify(design.lid)) as Record<string, unknown>;
    expect(lid.cutouts).toHaveLength(1);
    expect(reason('lid', { ...lid, stackableTop: true }, design)).toBe('preview');
    const [kept] = lid.cutouts as Record<string, unknown>[];
    expect(reason('lid', { ...lid, cutouts: [{ ...kept, x: 30 }] }, design)).toBe(
      'lid.cutouts belongs to the cutout editor, so this tool keeps it as it is.'
    );
  });

  it('takes null inside a value where the setting does, such as a wall cutout width', () => {
    const front = JSON.parse(
      JSON.stringify((open.walls as Record<string, unknown>).front)
    ) as object;
    expect(reason('walls.front', { ...front, enabled: true, widthMm: null })).not.toMatch(
      /takes no null/
    );
  });

  it('decides null by what the designer fills in, not by the defaults for new bins', () => {
    const tabbed = rules.migrate({
      ...DEFAULT_BIN_PARAMS,
      pullTab: { enabled: true, width: 30, height: 8 },
    });
    // The designer fills a pull tab's width in again, so the null would reset it.
    expect(reason('pullTab.width', null, tabbed)).toMatch(/takes a value, not null/);
    // A pull tab is optional, so null removes it, even when the defaults for new bins hold one.
    const withTab = designRules({
      defaults: () => ({ ...DEFAULT_BIN_PARAMS, pullTab: { enabled: true, width: 30, height: 8 } }),
      t: (key) => key,
    });
    const removed = prepareDesignChanges(
      tabbed,
      { summary: 'Remove it', target: 'open', set: [{ path: 'pullTab', value: null }] },
      withTab
    );
    expect(removed.kind).toBe('preview');
    if (removed.kind === 'preview') expect(removed.params.pullTab).toBeUndefined();
    // A nullable key goes back to null.
    const wide = rules.migrate({
      ...DEFAULT_BIN_PARAMS,
      walls: {
        ...DEFAULT_BIN_PARAMS.walls,
        front: { ...DEFAULT_BIN_PARAMS.walls.front, enabled: true, widthMm: 20 },
      },
    });
    expect(reason('walls.front.widthMm', null, wide)).toBe('preview');
  });

  it('takes a plain value where the setting also takes one, such as one lip color', () => {
    expect(reason('featureColors.lip', '#336699')).not.toMatch(
      /holds (a single value|a list|an object of settings)|is not a bin design setting/
    );
  });
});

describe('a whole slotConfig as the design read gives it', () => {
  const open = { ...DEFAULT_BIN_PARAMS } as unknown as Settings;
  const read = settingsOf(open).settings.slotConfig as Settings;
  const write = (value: Settings) =>
    prepareDesignChanges(
      open,
      { summary: 'Slots', target: 'open', set: [{ path: 'slotConfig', value }] },
      rules
    );

  it('passes without the two fields that the read leaves out, and the design keeps them', () => {
    expect(read).not.toHaveProperty('width');
    const change = { ...read, x: { enabled: true, pitch: 30 } };
    const prepared = write(change);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    const { width, depth } = DEFAULT_BIN_PARAMS.slotConfig;
    expect(prepared.params.slotConfig).toEqual({ ...change, width, depth });
  });

  it('still refuses one that lacks a field that the read gives', () => {
    const { x: _x, ...withoutX } = read;
    expect(write(withoutX)).toMatchObject({ kind: 'refused', data: { path: 'slotConfig' } });
  });
});

describe('a new interior style', () => {
  const open = { ...DEFAULT_BIN_PARAMS } as unknown as Record<string, unknown>;
  const write = (style: string, extra: { path: string; value: unknown }[] = []) =>
    prepareDesignChanges(
      open,
      { summary: 'Style', target: 'open', set: [{ path: 'style', value: style }, ...extra] },
      rules
    );

  it('switches as the style picker does, so a solid bin cuts its floor', () => {
    const solid = write('solid');
    if (solid.kind !== 'preview') throw new Error(JSON.stringify(solid));
    expect(solid.params).toMatchObject({ style: 'solid', base: { solid: true } });
    expect(solid.changes.map((change) => change.path)).toContain('base.solid');
  });

  it('refuses a solid style with a floor that the change keeps open', () => {
    const kept = write('solid', [{ path: 'base.solid', value: false }]);
    expect(kept).toMatchObject({ kind: 'refused', data: { path: 'base.solid' } });
  });
});

describe('the foot wall of an underside relief', () => {
  const settings = (base: Partial<typeof DEFAULT_BIN_PARAMS.base>): Record<string, unknown> => ({
    ...DEFAULT_BIN_PARAMS,
    base: { ...DEFAULT_BIN_PARAMS.base, ...base },
  });
  const write = (from: Record<string, unknown>, set: { path: string; value: unknown }[]) =>
    prepareDesignChanges(from, { summary: 'Feet', target: 'open', set }, rules);
  const baseAfter = (result: ReturnType<typeof write>): unknown => {
    if (result.kind !== 'preview') throw new Error(JSON.stringify(result));
    return result.params.base;
  };
  const relief = { lightweight: true, lightweightMode: 'underside' } as const;
  const pick = [
    { path: 'base.lightweight', value: true },
    { path: 'base.lightweightMode', value: 'underside' },
  ];

  it('starts at 2 mm when a change picks the relief, as the mode picker does', () => {
    const whole = [{ path: 'base', value: { ...DEFAULT_BIN_PARAMS.base, ...relief } }];
    for (const set of [pick, whole]) {
      expect(baseAfter(write(settings({}), set))).toMatchObject({ footWallThickness: 2 });
    }
  });

  it('takes the wall that the change names', () => {
    const set = [...pick, { path: 'base.footWallThickness', value: 1.2 }];
    expect(baseAfter(write(settings({}), set))).toMatchObject({ footWallThickness: 1.2 });
  });

  it('leaves the feet of a saved bin alone in another change', () => {
    const after = baseAfter(write(settings(relief), [{ path: 'base.style', value: 'magnet' }]));
    expect(after).toMatchObject(relief);
    expect(after).not.toHaveProperty('footWallThickness');
  });

  it('drops the wall with the relief, and refuses one that the change names there', () => {
    const inside = { path: 'base.lightweightMode', value: 'interior' };
    const from = settings({ ...relief, footWallThickness: 1.2 });
    expect(baseAfter(write(from, [inside]))).not.toHaveProperty('footWallThickness');
    const wall = { path: 'base.footWallThickness', value: 1.4 };
    for (const result of [write(from, [inside, wall]), write(settings({}), [wall])]) {
      expect(result).toMatchObject({ kind: 'refused', data: { path: 'base.footWallThickness' } });
    }
  });

  it('refuses a wall outside the range', () => {
    for (const value of [0.3, 3.5]) {
      const result = write(settings(relief), [{ path: 'base.footWallThickness', value }]);
      expect(result).toMatchObject({ kind: 'refused', data: { path: 'base.footWallThickness' } });
    }
  });

  it('accepts the minimum foot wall', () => {
    expect(
      baseAfter(write(settings(relief), [{ path: 'base.footWallThickness', value: 0.4 }]))
    ).toMatchObject({ footWallThickness: 0.4 });
  });
});

describe('a wall pattern by the name that the design read gives', () => {
  const open = { ...DEFAULT_BIN_PARAMS } as unknown as Record<string, unknown>;
  const pattern = (name: string) =>
    prepareDesignChanges(
      open,
      {
        summary: 'Pattern',
        target: 'open',
        set: [
          { path: 'wallPattern.enabled', value: true },
          { path: 'wallPattern.pattern', value: name },
        ],
      },
      rules
    );

  it.each(WALL_PATTERN_TYPES)('turns on %s', (name) => {
    const prepared = pattern(name);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    expect(prepared.params).toMatchObject({ wallPattern: { enabled: true, pattern: name } });
  });

  it('refuses a group name for a pattern, which the designer would store as honeycomb', () => {
    expect(pattern('kumiko')).toMatchObject({
      kind: 'refused',
      data: { path: 'wallPattern.pattern' },
    });
  });
});

describe('a design with an old problem', () => {
  const design = (settings: Settings) => rules.migrate({ ...DEFAULT_BIN_PARAMS, ...settings });
  const odd = design({ width: 6.6, depth: 4 });
  const change = (set: Settings, more: Settings = {}, using = rules) =>
    prepareDesignChanges(
      odd,
      {
        summary: 'Change',
        target: 'open',
        set: Object.entries(set).map(([path, value]) => ({ path, value })),
        ...more,
      },
      using
    );
  const refusedAt = (path: string) => ({ kind: 'refused', data: { path } });

  it.each(['open', 'copy'])(
    'takes a new height and keeps the odd width, on target %s',
    (target) => {
      expect(change({ height: 8 }, { target, name: 'Bin' })).toMatchObject({
        kind: 'preview',
        params: { width: 6.6, height: 8 },
        changes: [{ path: 'height' }],
      });
    }
  );

  it('refuses another odd width, and takes one on a step', () => {
    expect(change({ width: 6.7 })).toMatchObject(refusedAt('width'));
    expect(change({ width: 7 })).toMatchObject({ kind: 'preview', params: { width: 7 } });
  });

  it('goes on past the old problem to one that the change makes', () => {
    expect(change({ wallThickness: 1.3 })).toMatchObject(refusedAt('wallThickness'));
    expect(change({ depth: 4.2 })).toMatchObject(refusedAt('depth'));
    const sizes = { columns: [900, 900], rows: [null] };
    expect(change({}, { compartmentSizes: sizes })).toMatchObject({
      data: { path: expect.stringMatching(/^compartmentSizes/) },
    });
  });

  it('finds too many rows behind too many columns that the design had', () => {
    const grid = (rows: number) => ({
      ...DEFAULT_BIN_PARAMS.compartments,
      cols: 10,
      rows,
      cells: Array.from({ length: 10 * rows }, (_, i) => i),
    });
    const small = design({ width: 1, depth: 1, compartments: grid(1) });
    expect(rules.check(small)?.path).toBe('compartments.cols');
    expect(rules.check({ ...small, height: 8 }, small)).toBeNull();
    const more = { ...small, compartments: grid(10) };
    expect(rules.check(more, small)?.path).toBe('compartments.rows');
  });

  it('reads the width and the depth for the pattern size limit', () => {
    const wallPattern = { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true };
    const long = design({ width: 20, depth: 2, wallPattern });
    expect(rules.check({ ...long, height: 8 }, long)).toBeNull();
    expect(rules.check({ ...long, depth: 3 }, long)?.path).toBe('width');
  });

  it('never passes a problem that has no path', () => {
    const broken = { ...odd, style: 'bogus' };
    expect(rules.check({ ...broken, height: 8 }, broken)).toMatchObject({ path: null });
  });

  it('gives the first problem when nothing comes before, also for a new design', () => {
    expect(rules.check({ ...odd, wallThickness: 1.3 })).toEqual({
      path: 'width',
      reason: 'Width must be in 0.5 unit increments',
    });
    const oddDefaults = designRules({ defaults: () => odd, t: (key) => key });
    const made = change({ height: 8 }, { target: 'new', name: 'Bin' }, oddDefaults);
    expect(made).toMatchObject(refusedAt('width'));
  });
});

describe('a design with an overhang from the baseplate padding', () => {
  const NONE = { left: 0, right: 0, front: 0, back: 0 };
  const change = (overhang: object, path: string, value: unknown) =>
    prepareDesignChanges(
      { ...DEFAULT_BIN_PARAMS, overhang },
      { summary: 'Edge', target: 'open', set: [{ path, value }] },
      rules
    );

  it.each([
    { ...NONE, left: 60 },
    { ...NONE, left: 90, taper: { profile: 'chamfer', bandHeight: 8, ...NONE, left: 30 } },
  ])('keeps it when another setting changes: %j', (overhang) => {
    expect(change(overhang, 'height', 5)).toMatchObject({
      kind: 'preview',
      params: { height: 5, overhang },
    });
  });

  it('refuses a side over the limit of the designer in a design without one', () => {
    expect(change(NONE, 'overhang.left', 60)).toMatchObject({
      kind: 'refused',
      data: { path: 'overhang.left' },
    });
  });
});
