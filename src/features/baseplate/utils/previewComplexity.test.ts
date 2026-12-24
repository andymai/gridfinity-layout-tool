import { describe, it, expect } from 'vitest';
import {
  canUseDirectMeshPreview,
  estimatePreviewComplexity,
  shouldDeferBrepPreview,
  shouldSkipManifoldDraft,
  planPreviewDrafts,
  deferredPreviewSource,
  type DeferredPreviewSource,
  shouldAwaitPreviewBridge,
  DEFER_MAX_PIECE_CELLS,
  DEFER_TOTAL_CELLS,
  DEFER_LAST_BREP_MS,
} from './previewComplexity';
import { computeBaseplateTiling } from './splitPlanner';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { DrawerOutline } from '@/core/types';

/** A closed CCW rectangle outline spanning the plate's grid extent. */
function rectOutline(widthMm: number, depthMm: number): DrawerOutline {
  return {
    vertices: [
      { x: 0, y: 0 },
      { x: widthMm, y: 0 },
      { x: widthMm, y: depthMm },
      { x: 0, y: depthMm },
    ],
  };
}

function makeParams(overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams {
  return {
    width: 6,
    depth: 6,
    gridUnitMm: 42,
    magnetHoles: true,
    magnetDiameter: 6.5,
    magnetDepth: 2.4,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    ...overrides,
  };
}

const defer = (
  p: ResolvedBaseplateParams,
  bed = 256,
  lastMs: number | null = null,
  hasPreviewBridge = true
): boolean => shouldDeferBrepPreview(computeBaseplateTiling(p, bed), p, lastMs, hasPreviewBridge);

describe('estimatePreviewComplexity', () => {
  it('counts a single unsplit plate as its own cells', () => {
    const p = makeParams({ width: 6, depth: 6 });
    const { maxPieceCells, totalCells } = estimatePreviewComplexity(
      computeBaseplateTiling(p, 256),
      p
    );
    expect(maxPieceCells).toBe(36);
    expect(totalCells).toBe(36);
  });

  it('rounds fractional edges up (a half-unit edge carries full edge work)', () => {
    const p = makeParams({ width: 5.5, depth: 4 });
    const { maxPieceCells } = estimatePreviewComplexity(computeBaseplateTiling(p, 256), p);
    expect(maxPieceCells).toBe(6 * 4);
  });

  it('keys off the deduped piece set, not every placement', () => {
    // A large square plate splits into many pieces. With square corners and no
    // connectors, edge labels don't affect geometry, so equal-sized pieces share
    // a fingerprint — total unique cells stays far below pieces × cells.
    const p = makeParams({ width: 18, depth: 18, cornerRadius: 0 });
    const tiling = computeBaseplateTiling(p, 256);
    const { totalCells } = estimatePreviewComplexity(tiling, p);
    const naiveTotal = tiling.pieces.reduce(
      (sum, pc) => sum + Math.ceil(pc.widthUnits) * Math.ceil(pc.depthUnits),
      0
    );
    expect(tiling.isSplit).toBe(true);
    expect(totalCells).toBeLessThan(naiveTotal);
  });
});

describe('shouldDeferBrepPreview', () => {
  it('defers a large eco magnet plate onto the Manifold draft only when that kernel is up', () => {
    const eco = makeParams({ width: 10, depth: 10, ecoPlate: true });
    expect(defer(eco, 460)).toBe(true);
    expect(defer(eco, 460, null, false)).toBe(false);
    expect(defer(makeParams({ width: 10, depth: 10 }), 460, null, false)).toBe(true);
  });

  it('keeps an eco plate with detached margin rails on the exact build', () => {
    const railed = makeParams({
      width: 10,
      depth: 10,
      ecoPlate: true,
      detachMargins: true,
      paddingLeft: 10,
      paddingRight: 10,
    });
    expect(computeBaseplateTiling(railed, 460).margins.length).toBeGreaterThan(0);
    expect(defer(railed, 460)).toBe(false);
    expect(defer({ ...railed, ecoPlate: false }, 460)).toBe(true);
  });

  it('never defers an eco plate without magnets', () => {
    expect(
      defer(makeParams({ width: 10, depth: 10, ecoPlate: true, magnetHoles: false }), 460)
    ).toBe(false);
  });
  it('never defers when magnets are off (BREP is fast without per-cell holes)', () => {
    expect(defer(makeParams({ width: 20, depth: 20, magnetHoles: false }))).toBe(false);
  });

  it('does not defer a small magnet plate (gets the exact preview)', () => {
    expect(defer(makeParams({ width: 6, depth: 6 }))).toBe(false);
  });

  it('does not defer bed-bounded split pieces (each piece stays small)', () => {
    // A 12×12 plate on a 256mm bed tiles into ~6×6 pieces — none large enough,
    // and the deduped total stays under budget.
    expect(defer(makeParams({ width: 12, depth: 12 }))).toBe(false);
  });

  it('defers a large single plate on a big custom bed', () => {
    // 10×10 fits a 460mm bed in one piece → 100 cells ≥ DEFER_MAX_PIECE_CELLS.
    const p = makeParams({ width: 10, depth: 10 });
    expect(estimatePreviewComplexity(computeBaseplateTiling(p, 460), p).maxPieceCells).toBe(100);
    expect(defer(p, 460)).toBe(true);
  });

  it('defers a many-piece tiling whose total unique work is large', () => {
    // A big square plate dedups but still sums past DEFER_TOTAL_CELLS.
    const p = makeParams({ width: 26, depth: 26 });
    const { maxPieceCells, totalCells } = estimatePreviewComplexity(
      computeBaseplateTiling(p, 256),
      p
    );
    expect(maxPieceCells).toBeLessThan(DEFER_MAX_PIECE_CELLS);
    expect(totalCells).toBeGreaterThanOrEqual(DEFER_TOTAL_CELLS);
    expect(defer(p)).toBe(true);
  });

  it('defers adaptively once a real BREP run on this machine was slow', () => {
    const p = makeParams({ width: 6, depth: 6 }); // small, would not defer statically
    expect(defer(p, 256, null)).toBe(false);
    expect(defer(p, 256, DEFER_LAST_BREP_MS + 1)).toBe(true);
  });

  it('never defers a shaped (outlined) plate — it must run the exact BREP', () => {
    // The same 10×10 magnet plate that defers when rectangular, now shaped. The
    // direct-mesh is rectangles-only, so deferring would freeze a wrong preview;
    // shaped plates always run BREP even when otherwise over the cost threshold.
    expect(defer(makeParams({ width: 10, depth: 10 }), 460)).toBe(true);
    expect(defer(makeParams({ width: 10, depth: 10, outline: rectOutline(420, 420) }), 460)).toBe(
      false
    );
  });

  it('defers past the adaptive threshold only for rectangular plates, never shaped', () => {
    const shaped = makeParams({ width: 6, depth: 6, outline: rectOutline(252, 252) });
    expect(defer(shaped, 256, DEFER_LAST_BREP_MS + 1)).toBe(false);
  });
});

describe('deferredPreviewSource', () => {
  const source = (overrides: Partial<ResolvedBaseplateParams>): DeferredPreviewSource => {
    const plate = makeParams(overrides);
    return deferredPreviewSource(plate, computeBaseplateTiling(plate, 460));
  };

  it('needs the Manifold draft for eco reliefs and pop-out holes', () => {
    expect(source({ ecoPlate: true })).toBe('manifold');
    expect(source({ magnetPopOutHoles: true })).toBe('manifold');
    expect(source({ magnetPopOutHoles: true, magnetHoles: false })).toBe('direct');
  });

  it('prefers the Manifold draft where the underside has open cells', () => {
    expect(source({})).toBe('manifold-if-ready');
    expect(source({ solidFloor: true })).toBe('direct');
    expect(source({ lightweight: false })).toBe('direct');
    expect(source({ magnetHoles: false })).toBe('direct');
  });

  it('keeps the procedural mesh for detached rails, which the draft does not build', () => {
    expect(source({ detachMargins: true, paddingLeft: 10, paddingRight: 10 })).toBe('direct');
  });
});

describe('canUseDirectMeshPreview', () => {
  it('rejects an open underside while leaving ordinary plates on the fast path', () => {
    expect(canUseDirectMeshPreview(makeParams())).toBe(true);
    expect(canUseDirectMeshPreview(makeParams({ magnetPopOutHoles: true }))).toBe(false);
    expect(
      canUseDirectMeshPreview(makeParams({ magnetHoles: false, magnetPopOutHoles: true }))
    ).toBe(true);
  });
});

describe('shouldAwaitPreviewBridge', () => {
  const awaits = (p: ResolvedBaseplateParams, hasPreviewBridge: boolean): boolean =>
    shouldAwaitPreviewBridge(computeBaseplateTiling(p, 460), p, null, hasPreviewBridge);

  it('waits for the draft kernel before deciding a large eco magnet plate', () => {
    expect(awaits(makeParams({ width: 10, depth: 10, ecoPlate: true }), false)).toBe(true);
  });

  it('waits for the draft kernel when pop-out holes rule out the direct mesh', () => {
    const plate = makeParams({ width: 10, depth: 10, magnetPopOutHoles: true });
    expect(awaits(plate, false)).toBe(true);
    expect(awaits(plate, true)).toBe(false);
  });

  it('waits for it on a large plate with an open underside', () => {
    expect(awaits(makeParams({ width: 10, depth: 10 }), false)).toBe(true);
  });

  it('decides at once when the kernel is up, the plate is small, or no draft adds to it', () => {
    expect(awaits(makeParams({ width: 10, depth: 10, ecoPlate: true }), true)).toBe(false);
    expect(awaits(makeParams({ width: 4, depth: 4, ecoPlate: true }), false)).toBe(false);
    expect(awaits(makeParams({ width: 10, depth: 10, solidFloor: true }), false)).toBe(false);
  });
});

describe('shouldSkipManifoldDraft', () => {
  it('keeps the draft for eco plates, which it draws exactly', () => {
    expect(shouldSkipManifoldDraft(makeParams({ ecoPlate: true }))).toBe(false);
  });
  it('skips the draft for a shaped (outlined) plate — the draft duplicates the exact intersect', () => {
    expect(shouldSkipManifoldDraft(makeParams({ outline: rectOutline(252, 252) }))).toBe(true);
  });

  it('keeps the draft for a rectangular plate (no outline)', () => {
    expect(shouldSkipManifoldDraft(makeParams())).toBe(false);
  });
});

describe('planPreviewDrafts', () => {
  const plan = (
    overrides: Partial<Parameters<typeof planPreviewDrafts>[0]> = {}
  ): ReturnType<typeof planPreviewDrafts> =>
    planPreviewDrafts({
      params: makeParams(),
      hasPreviewBridge: true,
      lastBrepMs: null,
      skipBelowMs: 150,
      previousHadOutline: false,
      isBlank: false,
      ...overrides,
    });

  /**
   * Regression: the two drafts are complements, not alternatives. When the
   * Manifold draft graduated it replaced the procedural one via an `else if`,
   * which traded an ~11 ms first frame for a ~350 ms one (p90 ~1.3 s, and ~5 s
   * on a cold kernel) on the majority of baseplate previews. The procedural mesh
   * must paint FIRST and let Manifold refine it.
   */
  it('paints the procedural mesh before the Manifold draft on a bridge-backed edit', () => {
    expect(plan()).toBe('direct-then-manifold');
  });

  it('still paints the procedural mesh when no draft kernel is available', () => {
    expect(plan({ hasPreviewBridge: false })).toBe('direct');
  });

  /**
   * Without a draft kernel the procedural mesh is the only fill there is, and it
   * is cheap enough to be worth painting even when the exact is predicted fast.
   */
  it('paints the procedural mesh without a bridge even when the exact is predicted fast', () => {
    expect(plan({ hasPreviewBridge: false, lastBrepMs: 10 })).toBe('direct');
  });

  it('keeps the previous preview until a kernel result can show pop-out holes', () => {
    const params = makeParams({ magnetPopOutHoles: true });
    expect(plan({ params, hasPreviewBridge: false })).toBe('none');
    expect(plan({ params, hasPreviewBridge: true })).toBe('manifold');
    expect(plan({ params, hasPreviewBridge: true, lastBrepMs: 100 })).toBe('none');
  });

  it.each([
    ['pop-out holes', { magnetPopOutHoles: true }],
    ['eco reliefs', { ecoPlate: true }],
  ])('paints an approximate plate with %s when the canvas is blank', (_name, overrides) => {
    const params = makeParams(overrides);
    expect(plan({ params, isBlank: true, hasPreviewBridge: false })).toBe('direct');
    expect(plan({ params, isBlank: true, hasPreviewBridge: true })).toBe('direct-then-manifold');
  });

  it('paints a blank canvas even when the exact build is predicted fast', () => {
    expect(plan({ isBlank: true, lastBrepMs: 10 })).toBe('direct-then-manifold');
  });

  it('draws no rectangle on a blank canvas for a shaped plate', () => {
    const shaped = makeParams({ outline: rectOutline(252, 252) });
    expect(plan({ params: shaped, isBlank: true })).toBe('clear');
    expect(plan({ params: shaped, isBlank: true, previousHadOutline: true })).toBe('none');
  });

  it('skips both drafts when the exact build is predicted faster than the gate', () => {
    expect(plan({ lastBrepMs: 149 })).toBe('none');
  });

  it('drafts when the last exact build was at or above the gate', () => {
    expect(plan({ lastBrepMs: 150 })).toBe('direct-then-manifold');
  });

  /**
   * A shaped plate gets neither draft: the procedural mesh draws rectangles only
   * (wrong outline) and a Manifold draft repeats the exact build's own coplanar
   * outline clip for an indistinguishable result.
   */
  it('skips both drafts for a shaped plate, whatever the bridge or timing says', () => {
    const shaped = makeParams({ outline: rectOutline(252, 252) });
    const edit = { params: shaped, previousHadOutline: true };
    expect(plan(edit)).toBe('none');
    expect(plan({ ...edit, hasPreviewBridge: false })).toBe('none');
    expect(plan({ ...edit, lastBrepMs: 5000 })).toBe('none');
  });

  it('clears the rectangle on screen when a plate first gets an outline', () => {
    const shaped = makeParams({ outline: rectOutline(252, 252) });
    expect(plan({ params: shaped, previousHadOutline: false })).toBe('clear');
    expect(plan({ params: shaped, previousHadOutline: false, lastBrepMs: 5 })).toBe('clear');
    expect(plan({ params: shaped, previousHadOutline: false, hasPreviewBridge: false })).toBe(
      'clear'
    );
  });

  it('drafts an eco plate on Manifold alone, so its reliefs never flash solid', () => {
    expect(plan({ params: makeParams({ ecoPlate: true }) })).toBe('manifold');
  });

  it('paints the procedural mesh for an eco plate only until a draft kernel is up', () => {
    expect(plan({ params: makeParams({ ecoPlate: true }), hasPreviewBridge: false })).toBe(
      'direct'
    );
  });

  it('skips an eco draft when the exact build is predicted faster than the gate', () => {
    expect(plan({ params: makeParams({ ecoPlate: true }), lastBrepMs: 149 })).toBe('none');
  });
});
