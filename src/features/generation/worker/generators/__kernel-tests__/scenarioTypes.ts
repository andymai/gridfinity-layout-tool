/**
 * Scenario case type definitions and builders for bin generation tests.
 *
 * NOTE: When overriding nested objects in `params` (e.g. `base`, `label`),
 * you must spread the default first:
 *   `{ ...DEFAULT_BIN_PARAMS.base, stackingLip: true }`
 * TypeScript's structural typing enforces this for required nested fields.
 */
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Insert, Cutout } from '@/shared/types/bin';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { insertFootprint } from '@/shared/utils/insertPlacement';
import type { MeshData } from '@/features/generation/bridge/types';

// ─── Types ───────────────────────────────────────────────────────────────────

export type AssertionMode = 'snapshot' | 'structural';

/**
 * Configuration for comparison tests (e.g. solid vs hollow).
 *
 * @example Nested objects must spread defaults:
 * ```ts
 * compareWith: {
 *   params: { base: { ...DEFAULT_BIN_PARAMS.base, solid: false } },
 *   assert: (a, b) => expect(a.triangleCount).toBeLessThan(b.triangleCount),
 * }
 * ```
 */
export interface CompareWith {
  /** Parameter overrides for the comparison mesh. */
  params: Partial<BinParams>;
  forExport?: boolean;
  /** First arg = scenario result, second = comparison result. */
  assert: (scenarioResult: MeshData, comparisonResult: MeshData) => void;
}

export interface ScenarioCase {
  name: string;
  category: string;
  /** Overrides on DEFAULT_BIN_PARAMS. */
  params: Partial<BinParams>;
  forExport?: boolean;
  assert: AssertionMode;
  /**
   * Passed straight to `it()`, where an explicit value overrides the
   * generators project `testTimeout` in BOTH directions — a value below it is
   * a cap, not a raise. Annotate only scenarios that need more than the
   * project bound; leave the rest unset so the project bound applies.
   */
  timeout?: number;
  /** Runs after standard assertions with the generated mesh. */
  customAssert?: (result: MeshData, params: BinParams) => void;
  /** Generate a second mesh and compare. */
  compareWith?: CompareWith;
}

// ─── Builder ─────────────────────────────────────────────────────────────────

/**
 * Create a scenario case with sensible defaults.
 * - `assert` defaults to `'snapshot'`
 */
export function defineScenario(
  category: string,
  name: string,
  config: Omit<ScenarioCase, 'name' | 'category' | 'assert'> & Partial<Pick<ScenarioCase, 'assert'>>
): ScenarioCase {
  return {
    name,
    category,
    assert: 'snapshot',
    ...config,
  };
}

// ─── Param helpers ───────────────────────────────────────────────────────────

/** Build full BinParams from partial overrides. */
export function buildParams(overrides: Partial<BinParams>): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...overrides };
}

/**
 * Scenarios give each insert's x and y as its center, in mm from the center of
 * the interior. A design gives the left and front edges of its pocket, so this
 * moves each insert to that frame and keeps the pocket where it was written.
 */
export function centredInserts(params: Partial<BinParams>): Partial<BinParams> {
  const { innerW, innerD } = cutoutInterior(buildParams(params));
  return {
    ...params,
    inserts: (params.inserts ?? []).map((insert) => {
      const { width, depth } = insertFootprint(insert, 0, 0);
      return { ...insert, x: insert.x + (innerW - width) / 2, y: insert.y + (innerD - depth) / 2 };
    }),
  };
}

/** Factory for test Insert objects with sensible defaults. */
export function makeInsert(overrides: Partial<Insert>): Insert {
  return {
    id: 'test-insert',
    templateId: null,
    shape: 'circle',
    x: 0,
    y: 0,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    ...overrides,
  };
}

/**
 * Factory for test Cutout objects with sensible defaults.
 *
 * Accepts the legacy `scoopRadius` field as an alias for setting both axes
 * to the same value; lets existing fixtures keep working unchanged.
 */
export function makeCutout(overrides: Partial<Cutout> & { scoopRadius?: number }): Cutout {
  const { scoopRadius, ...rest } = overrides;
  const merged: Cutout = {
    id: 'test-cutout',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 15,
    depth: 15,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    scoopRadiusW: 0,
    scoopRadiusD: 0,
    ...rest,
  };
  if (
    scoopRadius !== undefined &&
    rest.scoopRadiusW === undefined &&
    rest.scoopRadiusD === undefined
  ) {
    return { ...merged, scoopRadiusW: scoopRadius, scoopRadiusD: scoopRadius };
  }
  return merged;
}
