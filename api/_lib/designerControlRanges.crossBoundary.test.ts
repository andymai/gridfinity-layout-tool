/**
 * The server refuses a whole design over one value out of range, and the app
 * then keeps it on the device without syncing it. So no limit here may be
 * tighter than what a control can set, or than what the published schema lets
 * a hand-written file carry.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { validateDesignerShare } from './designerValidation.js';
import { PULL_TAB_RANGES } from './designerPullTabValidation.js';

import { CONSTRAINTS as APP_CONSTRAINTS } from '../../src/core/constants.js';
import { DEFAULT_BIN_PARAMS } from '../../src/features/bin-designer/constants/defaults.js';
import {
  DESIGNER_CONSTRAINTS,
  DIVIDER_THICKNESS_OPTIONS,
  WALL_THICKNESS_OPTIONS,
} from '../../src/features/bin-designer/constants/gridfinity.js';
import { DEFAULT_TRAY_BOTTOM } from '../../src/features/bin-designer/types/base.js';
import { DEFAULT_CUTOUT_SPACING } from '../../src/features/bin-designer/types/cutout.js';
import type { BinParams } from '../../src/features/bin-designer/types/index.js';
import { getEligibleDividers } from '../../src/features/bin-designer/utils/compartments.js';
import {
  applyAngleShift,
  getDividerGeometry,
} from '../../src/features/bin-designer/utils/dividerAngle.js';
import { cutoutWallHeightMm, maxCutoutTopOffsetMm } from '../../src/shared/utils/cutoutFill.js';

type Json = Record<string, unknown>;

/** The server's complaint about a design with these params, or null. */
function refusal(params: unknown): string | null {
  const sent = JSON.parse(
    JSON.stringify({ type: 'designer', version: 1, params })
  ) as unknown as Json;
  const result = validateDesignerShare(sent, 2000);
  return result.valid ? null : result.error.message;
}

describe('the farthest value of a control whose range grows with the bin', () => {
  const tallest: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    height: DESIGNER_CONSTRAINTS.MAX_HEIGHT,
    heightUnitMm: APP_CONSTRAINTS.HEIGHT_UNIT_MM_MAX,
    extraWallHeightMm: DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT,
  };
  const wallTopMm =
    tallest.height * tallest.heightUnitMm + DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT;

  it('accepts a divider moved all the way across the widest bin', () => {
    const widest: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: DESIGNER_CONSTRAINTS.MAX_DIMENSION,
      gridUnitMm: APP_CONSTRAINTS.GRID_UNIT_MM_MAX,
      compartments: { cols: 12, rows: 1, thickness: 1.2, cells: [0, ...Array(11).fill(1)] },
    };
    const [divider] = getEligibleDividers(widest.compartments);
    const geometry = getDividerGeometry(
      { ...widest, dividerHeightMm: 15 },
      widest.compartments,
      divider
    );
    if (!geometry) throw new Error('expected a divider between the two compartments');
    const { offsetStart, offsetEnd } = applyAngleShift(
      { angleDeg: 0, shiftMm: Number.MAX_SAFE_INTEGER, leanDeg: 0 },
      geometry
    );
    expect(offsetStart).toBeGreaterThan(2000);
    expect(
      refusal({
        ...widest,
        compartments: {
          ...widest.compartments,
          dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart, offsetEnd }],
        },
      })
    ).toBeNull();
  });

  it('accepts dividers as high as the tallest wall', () => {
    expect(
      refusal({
        ...tallest,
        compartments: { ...tallest.compartments, dividerHeight: wallTopMm },
      })
    ).toBeNull();
  });

  it('accepts a label shelf at the top of the tallest wall', () => {
    expect(
      refusal({ ...tallest, label: { ...tallest.label, enabled: true, height: wallTopMm } })
    ).toBeNull();
  });

  it('accepts the lowest fill in the tallest bin', () => {
    const topOffset = maxCutoutTopOffsetMm(cutoutWallHeightMm(tallest));
    expect(
      refusal({ ...tallest, cutoutConfig: { ...tallest.cutoutConfig, topOffset } })
    ).toBeNull();
  });

  it.each(['topAccent', 'bottomAccent'] as const)('accepts a %s over the tallest wall', (band) => {
    const accent = { ...DEFAULT_BIN_PARAMS.featureColors.topAccent, heightMm: wallTopMm };
    expect(
      refusal({ ...tallest, featureColors: { ...tallest.featureColors, [band]: accent } })
    ).toBeNull();
  });
});

describe('the thickest option of the wall and divider sliders', () => {
  it('accepts it as the divider', () => {
    const thickest = Math.max(...DIVIDER_THICKNESS_OPTIONS);
    expect(
      refusal({
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, thickness: thickest },
      })
    ).toBeNull();
  });

  it('accepts it as the outer wall', () => {
    const thickest = Math.max(...WALL_THICKNESS_OPTIONS);
    expect(refusal({ ...DEFAULT_BIN_PARAMS, wallThickness: thickest })).toBeNull();
  });

  it('accepts a 2.6 mm divider and refuses a 2.7 mm one', () => {
    const divider = (thickness: number): string | null =>
      refusal({
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, thickness },
      });
    expect([divider(2.6), divider(2.7)]).toEqual([
      null,
      `compartments.thickness must be ${DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_THICKNESS}-2.6`,
    ]);
  });
});

interface NumberField {
  /** Where the design has the number. `*` is an entry of a list that the design leaves out. */
  readonly path: string;
  readonly schema: Json;
}

const schema = JSON.parse(
  readFileSync(join(process.cwd(), 'public/schema/bin-design.schema.json'), 'utf8')
) as { $defs: Record<string, Json> };

const CUTOUT: Json = {
  id: 'pocket',
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 20,
  depth: 20,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  openSides: [{ side: 'left', widthMm: 5 }],
  split: { a: { x: 0, y: 5 }, b: { x: 20, y: 5 }, cutDepth: 3 },
  array: { mode: 'grid', cols: 2, rows: 1, pitchX: 30, pitchY: 30 },
};

const OUTLINE: Json = {
  ...CUTOUT,
  id: 'outline',
  shape: 'path',
  openSides: undefined,
  split: undefined,
  path: [
    { x: 0, y: 0, handleIn: { dx: 1, dy: 1 }, handleOut: { dx: 1, dy: 1 } },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
  ],
  holes: [
    [
      { x: 5, y: 5 },
      { x: 8, y: 5 },
      { x: 8, y: 8 },
    ],
  ],
};

/** A design that carries each optional part, so a probe of one field meets no other refusal. */
const FULL_DESIGN: Json = {
  ...DEFAULT_BIN_PARAMS,
  base: { ...DEFAULT_BIN_PARAMS.base, trayBottom: DEFAULT_TRAY_BOTTOM },
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
  compartments: {
    cols: 2,
    rows: 1,
    thickness: 1.2,
    cells: [0, 1],
    dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0 }],
    labelPlateWidths: [1],
    floorRaises: [0],
    stash: [{ w: 1, h: 1 }],
  },
  cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, spacing: DEFAULT_CUTOUT_SPACING },
  cutouts: [CUTOUT, OUTLINE],
  cutoutToolSets: {
    set: {
      family: 'driveSocket',
      drive: '3/8',
      length: 'standard',
      diametersMm: { '15': 20.2 },
      units: 'metric',
      sizes: ['15'],
      style: 'flat',
      clearanceMm: 0.5,
      labelSizeMm: 5,
    },
  },
  inserts: [{ ...CUTOUT, openSides: undefined, split: undefined, array: undefined }],
  lid: { ...DEFAULT_BIN_PARAMS.lid, cutouts: [CUTOUT, OUTLINE] },
  raisedShapes: [CUTOUT, OUTLINE],
  surfaceText: { wallStyles: { front: {} } },
  knifeRest: { enabled: true, style: 'companion' },
  wallLabelSlots: {
    enabled: true,
    sides: { front: true, back: false, left: false, right: false },
    everyCells: 1,
  },
  pullTab: {
    enabled: true,
    wall: 'width',
    ...Object.fromEntries(Object.entries(PULL_TAB_RANGES).map(([key, [min]]) => [key, min])),
  },
};

/** Numbers that no range can state: each must agree with another part of the design. */
const AGREES_WITH_ANOTHER_FIELD = [
  /^height$/, // a base-only bin may be lower than other bins
  /^label\.height$/, // more than the shelf's depth
  /^(compartments|cellMask|slotConfig\.customGrid)\.(cols|rows|cells\.\*)$/,
  /^compartments\.(drawnUnitCells|backgroundIds)\.\*$/, // compartment ids
  /^compartments\.dividerOverrides\.\*\.compartment[AB]$/,
  /^meshAssets\./, // measured from the mesh; importedMeshValidation tests them
];

function numberFields(
  node: Json,
  path: string,
  value: unknown,
  seen: readonly string[] = []
): NumberField[] {
  if (typeof node.$ref === 'string') {
    const name = node.$ref.split('/').at(-1) ?? '';
    return seen.includes(name)
      ? []
      : numberFields(schema.$defs[name] ?? {}, path, value, [...seen, name]);
  }
  const types = [node.type].flat();
  const own =
    (types.includes('number') || types.includes('integer')) && node.enum === undefined
      ? [{ path, schema: node }]
      : [];
  const child = (schemaNode: unknown, key: string): NumberField[] =>
    numberFields(
      schemaNode as Json,
      path === '' ? key : `${path}.${key}`,
      (value as Json | null | undefined)?.[key],
      seen
    );
  const properties = Object.entries(node.properties ?? {}).flatMap(([key, of]) => child(of, key));
  // The keys of a list or a map come from the design; with none, `*` stands for them.
  const named = Object.keys(node.properties ?? {});
  const keys = Object.keys(value ?? {}).filter((key) => !named.includes(key));
  const entries = [node.items, node.additionalProperties]
    .filter((of) => typeof of === 'object')
    .flatMap((of) => (keys.length > 0 ? keys : ['*']).flatMap((key) => child(of, key)));
  const options = [node.anyOf, node.oneOf, node.allOf].flatMap((of) =>
    ((of ?? []) as Json[]).flatMap((option) => numberFields(option, path, value, seen))
  );
  return [...own, ...properties, ...entries, ...options];
}

function withValue(path: string, value: number): Json {
  const design = structuredClone(FULL_DESIGN);
  const keys = path.split('.');
  let parent = design;
  for (const key of keys.slice(0, -1)) {
    parent[key] ??= {};
    parent = parent[key] as Json;
  }
  parent[keys.at(-1) ?? ''] = value;
  return design;
}

/** The ends of what the schema permits. A missing limit permits any number. */
function extremes({ schema: field }: NumberField): readonly [number, number] {
  const step = field.type === 'integer' ? 1 : 1e-6;
  const end = (inclusive: unknown, exclusive: unknown, inward: number, open: number): number => {
    if (typeof inclusive === 'number') return inclusive;
    return typeof exclusive === 'number' ? exclusive + inward : open;
  };
  return [
    end(field.minimum, field.exclusiveMinimum, step, -1e6),
    end(field.maximum, field.exclusiveMaximum, -step, 1e6),
  ];
}

const placeOf = (path: string): string => path.replace(/\.\d+/g, '.*');

describe('a number that the published schema permits', () => {
  // One field for each place in the schema, at an entry that the design has if there is one.
  const places = new Map<string, NumberField>();
  for (const field of numberFields(schema.$defs.BinParams, '', FULL_DESIGN)) {
    const place = placeOf(field.path);
    if (AGREES_WITH_ANOTHER_FIELD.some((rule) => rule.test(place))) continue;
    if (places.get(place)?.path.includes('*') !== false) places.set(place, field);
  }
  const fields = [...places.values()];

  it('starts from a design that the server accepts', () => {
    expect(refusal(FULL_DESIGN)).toBeNull();
  });

  it.each([
    ['wallThickness', WALL_THICKNESS_OPTIONS],
    ['compartments.thickness', DIVIDER_THICKNESS_OPTIONS],
  ])('reaches the thickest slider option in %s', (path, options) => {
    const field = fields.find((candidate) => candidate.path === path);
    expect(field && extremes(field)[1]).toBe(Math.max(...options));
  });

  it('has an entry in each list that holds numbers', () => {
    expect(fields.filter(({ path }) => path.includes('*'))).toEqual([]);
  });

  it.each(fields)('is accepted in $path', (field) => {
    const [low, high] = extremes(field);
    expect([refusal(withValue(field.path, low)), refusal(withValue(field.path, high))]).toEqual([
      null,
      null,
    ]);
  });
});
