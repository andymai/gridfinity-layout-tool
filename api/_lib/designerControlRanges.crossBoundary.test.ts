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
import { DESIGNER_CONSTRAINTS } from '../../src/features/bin-designer/constants/gridfinity.js';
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

interface NumberField {
  readonly path: string;
  readonly schema: Json;
}

const schema = JSON.parse(
  readFileSync(join(process.cwd(), 'public/schema/bin-design.schema.json'), 'utf8')
) as { $defs: Record<string, Json> };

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
  },
  cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, spacing: DEFAULT_CUTOUT_SPACING },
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

// Limits that depend on another field, which a range cannot state.
const DEPENDS_ON_ANOTHER_FIELD = new Set([
  'height', // a base-only bin may be lower than other bins
  'label.height', // more than the shelf's depth
  'compartments.cols', // with `cells`
  'compartments.rows',
  'compartments.dividerOverrides.0.compartmentA', // with `cells`
  'compartments.dividerOverrides.0.compartmentB',
  'cellMask.cols', // with `cells`
  'cellMask.rows',
]);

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
  const own =
    (node.type === 'number' || node.type === 'integer') && node.enum === undefined
      ? [{ path, schema: node }]
      : [];
  const properties = Object.entries((node.properties ?? {}) as Record<string, Json>).flatMap(
    ([key, child]) =>
      numberFields(
        child,
        path === '' ? key : `${path}.${key}`,
        (value as Json | undefined)?.[key],
        seen
      )
  );
  const items =
    Array.isArray(value) && value.length > 0 && typeof value[0] === 'object'
      ? numberFields((node.items ?? {}) as Json, `${path}.0`, value[0], seen)
      : [];
  const options = (['anyOf', 'oneOf', 'allOf'] as const).flatMap((key) =>
    ((node[key] ?? []) as Json[]).flatMap((option) => numberFields(option, path, value, seen))
  );
  return [...own, ...properties, ...items, ...options];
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

describe('a number that the published schema permits', () => {
  const fields = numberFields(schema.$defs.BinParams, '', FULL_DESIGN).filter(
    (field) => !DEPENDS_ON_ANOTHER_FIELD.has(field.path)
  );

  it('starts from a design that the server accepts', () => {
    expect(refusal(FULL_DESIGN)).toBeNull();
    expect(fields.length).toBeGreaterThan(150);
  });

  it.each(fields)('is accepted in $path', (field) => {
    const [low, high] = extremes(field);
    expect([refusal(withValue(field.path, low)), refusal(withValue(field.path, high))]).toEqual([
      null,
      null,
    ]);
  });
});
