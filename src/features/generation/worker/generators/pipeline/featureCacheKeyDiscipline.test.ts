// @vitest-environment node
/**
 * Discipline test for the FeatureBuilder cache-key contract.
 *
 * The contract every builder owes the feature cache is one sentence: two
 * parameter sets that share a `cacheKey` must `build` the same geometry.
 * Breaking it is the most repeatable defect class in this generator — a
 * feature grows an input and its key does not follow, so an edit to that
 * input silently serves the previous shape. #3603 swept all 34 key sites by
 * hand and found four; this test is that sweep, automated, so the fifth is
 * caught by CI rather than by a printed part.
 *
 * How it works, per builder, over scenarios that actually exercise it:
 *
 *  1. Build once behind a recording Proxy to learn which `params` the builder
 *     touches. Every leaf under a touched object becomes a candidate — a guard
 *     that short-circuits hides its siblings from the recorder, and those are
 *     exactly the ones a key is likely to have missed.
 *  2. Perturb each candidate, settle the result on the implication rules, and
 *     discard it if the key moved (correctly re-keyed) or `shouldBuild` flipped
 *     (the builder is skipped entirely, so nothing can be served stale).
 *  3. What survives shares a key. Build it and compare the solids.
 *  4. Confirm each surviving candidate against a WHOLE BIN with a warm cache,
 *     and fail only on those.
 *
 * Step 4 is not ceremony. A builder's solid can differ in ways the bin cannot
 * see: `compartments.thickness` sizes the wall-cutout cutter's extrude depth,
 * and the extra depth sweeps empty space, so that cutter differs while every
 * bin built from it is identical. Failing on the builder-level difference
 * alone would report a defect that does not exist — and if a later change ever
 * makes that depth matter, step 4 promotes it on its own.
 *
 * Two ways this test asks to be maintained, both deliberate:
 *
 *  - A candidate leaf with no entry in `PERTURBATIONS` fails. That is the
 *    trigger: it only fires for a new parameter a cached builder actually
 *    reads, which is precisely when someone has to think about the key.
 *  - `FIXTURES_PER_BUILDER` scenarios are drawn from `ALL_SCENARIOS`, so a new
 *    feature inherits this sweep the moment it has a scenario.
 *
 * Scope is `BIN_FEATURE_BUILDERS` — the keys reachable through the builder
 * protocol. Three caches that key themselves outside it have their own sweep:
 * the shell and the socket in `wholeBinCacheKeys.test.ts` (on main only, so run
 * it by hand after a change to either key), and the baseplate slab in
 * `baseplateCaches.sweep.test.ts`. The two pattern compounds and the text
 * solids are NOT covered and still need their own tests;
 * `wallPatternBuilder.cache.test.ts` is the example to follow.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { box, mesh } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import type { BinParams } from '@/shared/types/bin';
import { initBrepjs } from '../__kernel-tests__/wasmInit';
import { clearAllCaches } from '../shapeCache';
import { ALL_SCENARIOS } from '../scenarios';
import { createInitialContext } from './context';
import { BIN_FEATURE_BUILDERS } from './featureComposition';
import type { FeatureBuilder } from './featureBuilder';
import { FeatureTag } from '../featureTags';
import {
  binVolume,
  getAt,
  leafPaths,
  perturbationFor,
  recordingProxy,
  servesStaleBin,
  setAt,
  settle,
} from './cacheKeySweep';

/** Scenarios swept per builder. Two is enough to reach both branches of the
 *  gates that vary by bin (lipped/lipless, rectangular/polygon) without paying
 *  for all 515. */
const FIXTURES_PER_BUILDER = 2;

// ─── Geometry comparison ─────────────────────────────────────────────────────

function fingerprintShapes(shapes: readonly Shape3D[] | null): string {
  if (!shapes || shapes.length === 0) return 'none';
  return shapes
    .map((shape) => {
      const { vertices } = mesh(shape, { tolerance: 0.1, angularTolerance: 0.5 });
      // FNV-1a over all four bytes of each quantized ordinate. Folding only the
      // low byte in would collide on sub-0.256mm moves, and a collision here
      // reads as "the geometry did not change" — the direction that hides a
      // missing key rather than inventing one.
      let hash = 2166136261;
      for (let i = 0; i < vertices.length; i++) {
        let q = Math.round(vertices[i] * 1000);
        for (let byte = 0; byte < 4; byte++) {
          hash = Math.imul(hash ^ (q & 0xff), 16777619);
          q >>>= 8;
        }
      }
      return `${vertices.length}:${(hash >>> 0).toString(16)}`;
    })
    .join(',');
}

function buildFingerprint(builder: FeatureBuilder, params: BinParams): string {
  const ctx = createInitialContext(params, undefined, false, undefined, undefined);
  const shapes = builder.build(ctx);
  const printed = fingerprintShapes(shapes);
  if (shapes) for (const shape of shapes) shape.delete();
  return printed;
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

interface Fixture {
  readonly name: string;
  readonly params: BinParams;
}

/**
 * Wall text has no entry in `ALL_SCENARIOS`, and its builders need a loaded
 * face before they emit anything, so they are supplied here rather than left
 * uncovered.
 */
const TEXT_FIXTURES: readonly Fixture[] = [
  {
    name: 'engraved wall text',
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      height: 4,
      surfaceText: { walls: { front: 'HELLO' } },
    },
  },
  {
    name: 'embossed wall text',
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      height: 4,
      surfaceText: { walls: { front: 'HELLO' } },
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'emboss' },
    },
  },
  {
    name: 'engraved floor text',
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      height: 4,
      surfaceText: { floorText: 'HELLO' },
    },
  },
  {
    name: 'embossed floor text',
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      height: 4,
      surfaceText: { floorText: 'HELLO' },
      textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, mode: 'emboss' },
    },
  },
];

function fixturesFor(builder: FeatureBuilder): Fixture[] {
  const candidates: Fixture[] = [
    ...TEXT_FIXTURES,
    ...ALL_SCENARIOS.map((scenario) => ({
      name: scenario.name,
      params: { ...DEFAULT_BIN_PARAMS, ...scenario.params },
    })),
  ];

  const chosen: Fixture[] = [];
  for (const candidate of candidates) {
    if (chosen.length >= FIXTURES_PER_BUILDER) break;
    const params = settle(candidate.params);
    let fingerprint: string;
    try {
      const ctx = createInitialContext(params, undefined, false, undefined, undefined);
      if (!builder.shouldBuild(ctx)) continue;
      fingerprint = buildFingerprint(builder, params);
    } catch {
      continue;
    }
    // A builder that produces nothing here caches nothing, so it has no stale
    // entry to serve and the sweep would only measure `none === none`.
    if (fingerprint !== 'none') chosen.push({ name: candidate.name, params });
  }
  return chosen;
}

// ─── The sweep ───────────────────────────────────────────────────────────────

interface Collision {
  readonly path: string;
  readonly from: unknown;
  readonly to: unknown;
}

function sweep(
  builder: FeatureBuilder,
  fixture: Fixture
): { collisions: Collision[]; undeclared: string[] } {
  const base = createInitialContext(fixture.params, undefined, false, undefined, undefined);
  const baseKey = builder.cacheKey(base);

  const touched = new Set<string>();
  const recorded = { ...base, params: recordingProxy(fixture.params, touched) };
  const recordedShapes = builder.build(recorded);
  if (recordedShapes) for (const shape of recordedShapes) shape.delete();

  const baseFingerprint = buildFingerprint(builder, fixture.params);
  const candidates = leafPaths(fixture.params).filter((leaf) =>
    [...touched].some(
      (read) => leaf === read || leaf.startsWith(`${read}.`) || read.startsWith(`${leaf}.`)
    )
  );

  const collisions: Collision[] = [];
  const undeclared: string[] = [];
  for (const path of candidates) {
    const current = getAt(fixture.params, path);
    const perturbation = perturbationFor(path, current);
    if (!perturbation) {
      undeclared.push(`${path} (currently ${JSON.stringify(current)})`);
      continue;
    }
    if (perturbation.kind === 'skip') continue;

    const perturbed = settle(setAt(fixture.params, path, perturbation.next) as BinParams);
    // A rule may have pulled the value straight back; nothing changed to test.
    if (JSON.stringify(getAt(perturbed, path)) === JSON.stringify(current)) continue;

    try {
      const ctx = createInitialContext(perturbed, undefined, false, undefined, undefined);
      if (!builder.shouldBuild(ctx)) continue;
      if (builder.cacheKey(ctx) !== baseKey) continue;
      if (buildFingerprint(builder, perturbed) === baseFingerprint) continue;
    } catch {
      continue;
    }
    collisions.push({ path, from: current, to: perturbation.next });
  }
  return { collisions, undeclared };
}

// ─── Test ────────────────────────────────────────────────────────────────────

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 60_000);

describe('FeatureBuilder cache-key discipline', () => {
  it.each(BIN_FEATURE_BUILDERS.map((builder) => [builder.name, builder] as const))(
    '%s keys on every param that moves its geometry',
    (name, builder) => {
      const fixtures = fixturesFor(builder);
      expect(
        fixtures.length,
        `No scenario exercises ${name}, so its cache key is unverified. Add one to ALL_SCENARIOS (or to TEXT_FIXTURES) that makes this builder produce geometry.`
      ).toBeGreaterThan(0);

      const confirmed: string[] = [];
      const undeclared = new Set<string>();

      for (const fixture of fixtures) {
        const result = sweep(builder, fixture);
        for (const entry of result.undeclared) undeclared.add(entry);

        for (const collision of result.collisions) {
          const perturbed = settle(
            setAt(fixture.params, collision.path, collision.to) as BinParams
          );
          if (!servesStaleBin(fixture.params, perturbed)) continue;
          confirmed.push(
            `${collision.path}: ${JSON.stringify(collision.from)} -> ${JSON.stringify(collision.to)} ` +
              `(scenario "${fixture.name}") — same cacheKey, different bin`
          );
        }
      }

      expect(
        [...undeclared],
        `${name} reads params this test cannot perturb. Add each to PERTURBATIONS with a valid alternative value, or \`false\` if it cannot affect geometry.`
      ).toEqual([]);

      expect(
        confirmed,
        `${name}.cacheKey omits an input its build reads, so editing it serves the previous geometry from the feature cache.`
      ).toEqual([]);
    },
    240_000
  );
});

/**
 * The sweep above reports nothing on a healthy tree, so nothing it depends on
 * is exercised by a green run — the recording Proxy could stop seeing reads,
 * or the confirmation could stop discriminating, and the result would still be
 * a pass. These two pin the detector against that.
 */
describe('the detector itself', () => {
  it('reports a builder whose key ignores an input its build reads', () => {
    const miskeyed: FeatureBuilder = {
      name: 'miskeyedProbe',
      tag: FeatureTag.SLOT,
      target: 'cut',
      shouldBuild: () => true,
      cacheKey: () => 'constant',
      build: (ctx) => [box(ctx.params.wallThickness * 4, 10, 10)],
    };

    const [fixture] = fixturesFor(miskeyed);
    expect(fixture, 'the probe builds on every bin, so it must find a fixture').toBeDefined();
    if (!fixture) return;

    const { collisions } = sweep(miskeyed, fixture);
    expect(collisions.map((c) => c.path)).toEqual(['wallThickness']);
  }, 60_000);

  it('measures a bin finely enough to separate two of them', () => {
    // If the confirmation's measure went blind, every candidate would be
    // dismissed as benign and the sweep could never fail again.
    const base = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 };
    clearAllCaches();
    const thin = binVolume({ ...base, wallThickness: 1.2 });
    clearAllCaches();
    const thick = binVolume({ ...base, wallThickness: 1.6 });
    clearAllCaches();
    expect(Math.abs(thick - thin)).toBeGreaterThan(1e-6);
  }, 60_000);
});
