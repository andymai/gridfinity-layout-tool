// @vitest-environment node
import { beforeAll, describe, it, expect } from 'vitest';
import type { ResolvedScrewHole } from '@/shared/generation/screwHolePlacement';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { getGenerateBaseplate, initBrepjs } from './__kernel-tests__/wasmInit';
import { slabPocketsCacheKey } from './baseplateCacheKeys';
import { clearBaseplateCaches, slabWithPocketsCache } from './baseplateCaches';
import { sweepWarmAgainstCold } from './pipeline/cacheKeySweep';

const base = (overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 4,
  depth: 4,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2.4,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  lightweight: true,
  connectorNubs: true,
  edges: { left: 'join', right: 'join', front: 'join', back: 'join' },
  ...overrides,
});

describe('slabPocketsCacheKey — pocket mask vs outline (issue #2528)', () => {
  it('slabPocketsCacheKey keys on the pocket mask, not the outline curve', () => {
    const rectKey = slabPocketsCacheKey(base(), []);
    const maskAKey = slabPocketsCacheKey(base(), [], 'abc123');
    const maskBKey = slabPocketsCacheKey(base(), [], 'def456');
    expect(maskAKey).not.toBe(rectKey);
    expect(maskBKey).not.toBe(maskAKey);
    // Outlines that pocket the same cells hash to the same mask and share the
    // slab entry by design — the outline intersect runs post-cache.
    expect(slabPocketsCacheKey(base(), [], 'abc123')).toBe(maskAKey);
  });
});

describe('slabPocketsCacheKey under screws', () => {
  const key = (holes: ResolvedScrewHole[], overrides?: Partial<ResolvedBaseplateParams>) =>
    slabPocketsCacheKey(base(overrides), holes);
  const floor = (x: number, y: number): ResolvedScrewHole => ({ x, y, site: 'floor' });

  it('keeps plates apart whose floor screws sit in other cells', () => {
    expect(key([floor(-76, -76)])).not.toBe(key([floor(76, 76)]));
    expect(key([floor(-76, -76)])).not.toBe(key([]));
  });

  it('shares the slab between plates whose screws need no floor', () => {
    expect(key([{ x: -91, y: -92, site: 'margin' }])).toBe(key([]));
    expect(key([{ x: 0, y: 0, site: 'junction', seatBelowTopMm: 1 }])).toBe(key([]));
  });

  it('tells a screw pad from a solid floor of the same depth', () => {
    const solid = key([], { solidFloor: true, solidFloorThickness: 3.1 });
    expect(key([], { screwPadThicknessMm: 3.1 })).not.toBe(solid);
  });
});

interface PieceBuild {
  readonly piece: ResolvedBaseplateParams;
  readonly forExport: boolean;
}

describe('the slab of split pieces of one size', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 60_000);

  it.each<Partial<ResolvedBaseplateParams>>([
    { connectorStyle: 'dovetail', magnetHoles: true },
    { connectorStyle: 'snapClip' },
  ])(
    'is cut once for $connectorStyle pieces of any edges, in preview and export quality',
    (options) => {
      let mostSlabs = 0;
      const { stale, moved } = sweepWarmAgainstCold<PieceBuild>({
        base: {
          piece: base({ width: 2, depth: 2, cornerRadius: 4, ...options }),
          forExport: false,
        },
        edits: [
          {
            path: 'piece.edges',
            next: { left: 'exterior', right: 'join', front: 'exterior', back: 'join' },
          },
          {
            path: 'piece.edges',
            next: { left: 'join', right: 'exterior', front: 'join', back: 'exterior' },
          },
          {
            path: 'piece.edges',
            next: { left: 'exterior', right: 'exterior', front: 'exterior', back: 'exterior' },
          },
          { path: 'forExport', next: true },
        ],
        build: ({ piece, forExport }) => {
          const mesh = getGenerateBaseplate()(piece, () => undefined, forExport);
          mostSlabs = Math.max(mostSlabs, slabWithPocketsCache.size);
          return mesh;
        },
        clearCaches: clearBaseplateCaches,
      });
      expect(stale, 'A piece on the shared slab differs from the same piece built cold.').toEqual(
        []
      );
      expect(moved).toEqual(['piece.edges', 'piece.edges', 'piece.edges', 'forExport']);
      expect(mostSlabs).toBe(1);
    },
    60_000
  );
});
