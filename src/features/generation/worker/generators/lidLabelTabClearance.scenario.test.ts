/**
 * Lid-vs-label-tab clearance.
 *
 * The bin and its lid are separate solids, so nothing about either mesh says
 * they interpenetrate: both are watertight, both have plausible triangle
 * counts, and every bounding-box assertion passes while the lid physically
 * cannot seat (CLAUDE.md gotcha #10). The only way to see the defect is to
 * mate the two and probe inside the assembly, which is what this file does.
 *
 * Before the fix, a full-width back tab and a 100%-coverage lid overlapped by
 * 1.25mm along the left and right rails — the shelf top sits inside the band
 * the rail sweeps. A 2x2 bin with a deeper tab reached that state at 75%,
 * which is the "75 or higher" from the report.
 *
 *   pnpm run test:run src/features/generation/worker/generators/lidLabelTabClearance.scenario
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import {
  lidZOffset,
  RAIL_ENGAGEMENT_CEILING,
  RAIL_ENGAGEMENT_FLOOR,
  worstRailInterference,
} from './__kernel-tests__/lidSeating';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, LabelTabEdges, LabelTabSupport } from '@/features/bin-designer/types';

interface Case {
  readonly name: string;
  readonly depth: number;
  readonly coverage: number;
  readonly edges: LabelTabEdges;
  readonly tabDepth: number;
  readonly support: LabelTabSupport;
  readonly overhang?: BinParams['overhang'];
  /** Tab width as a percentage of its compartment; defaults to full width. */
  readonly tabWidth?: number;
  /**
   * Rails expected on the tab's own wall. Set only where the point of the case
   * is that segments SURVIVE beside a narrow tab: absence-of-collision is
   * satisfied by building no rail at all, which is exactly what the pre-
   * code did.
   */
  readonly expectAnchorRails?: number;
  /** Extra wall height; the label follows it, as a design edited after it does. */
  readonly collar?: number;
  /** Defaults off, to test the notching path. */
  readonly relieveInterior?: boolean;
}

/**
 * Most cases interfered before the fix. The two baselines never did (the rail
 * did not reach the tab), and neither did the two partial-rail cases: the old
 * code dropped the whole wall, so a narrow tab had nothing to collide with.
 * Those two carry a positive assertion instead, below.
 */
const CASES: readonly Case[] = [
  {
    name: 'baseline 50% clears',
    depth: 3,
    coverage: 50,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
  },
  {
    name: 'baseline 75% clears',
    depth: 3,
    coverage: 75,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
  },
  {
    name: '100% on a 2x3 bin',
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
  },
  {
    name: '100% on a 2x2 bin',
    depth: 2,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
  },
  {
    name: '75% with a deep tab',
    depth: 2,
    coverage: 75,
    edges: 'back',
    tabDepth: 16,
    support: 'bracket',
  },
  {
    name: 'solid support at 100%',
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'solid',
  },
  {
    name: 'front-anchored tabs',
    depth: 3,
    coverage: 100,
    edges: 'front',
    tabDepth: 12,
    support: 'bracket',
  },
  {
    name: 'tabs on both edges',
    depth: 3,
    coverage: 100,
    edges: 'both',
    tabDepth: 12,
    support: 'bracket',
  },
  {
    name: 'symmetric overhang at 100%',
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
    overhang: { left: 4, right: 4, front: 4, back: 4, feet: false },
  },
  {
    name: 'partial back rails beside a narrow tab',
    expectAnchorRails: 2,
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
    tabWidth: 40,
  },
  {
    name: 'partial back rails beside a narrow front tab',
    expectAnchorRails: 2,
    depth: 3,
    coverage: 100,
    edges: 'front',
    tabDepth: 12,
    support: 'bracket',
    tabWidth: 40,
  },
  {
    name: 'shelf raised into a 4mm collar at 100%',
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
    collar: 4,
  },
  {
    name: 'shelf raised into a 4mm collar under a relieving lid',
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
    collar: 4,
    relieveInterior: true,
  },
  {
    name: 'asymmetric overhang at 100%',
    depth: 3,
    coverage: 100,
    edges: 'back',
    tabDepth: 12,
    support: 'bracket',
    overhang: { left: 0, right: 6, front: 2, back: 0, feet: false },
  },
];

function makeParams(c: Case): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: c.depth,
    height: 6,
    ...(c.overhang ? { overhang: c.overhang } : {}),
    ...(c.collar ? { extraWallHeightMm: c.collar } : {}),
    label: {
      ...DEFAULT_BIN_PARAMS.label,
      enabled: true,
      ...(c.collar ? { followsExtraWallHeight: true } : {}),
      support: c.support,
      depth: c.tabDepth,
      width: c.tabWidth ?? 100,
      alignment: 'center',
      edges: c.edges,
    },
    lid: {
      ...DEFAULT_BIN_PARAMS.lid,
      enabled: true,
      attachment: 'clickRails',
      clickRails: { front: true, back: true, left: true, right: true },
      clickRailCoverage: c.coverage,
      // Pins the NOTCHING path: `relieveInterior` defaults on for new
      // designs, which steps the interior aside and makes the rails whole, so
      // leaving it would test a different mechanism than this file is about.
      relieveInterior: c.relieveInterior ?? false,
    },
  };
}

beforeAll(async () => {
  await initBrepjs();
}, 180000);

describe('lid click rails clear label tabs', () => {
  it.each(CASES)(
    '$name',
    async (c) => {
      const { generateLid } = await import('./lidOrchestrator');
      const params = makeParams(c);
      const bin = getGenerateBin()(params, undefined, false);
      const lid = generateLid(params);
      if (!bin) throw new Error('expected the bin to build');
      if (!lid) throw new Error('expected the lid to build');

      // 0.05mm absorbs mesh tessellation noise on the curved corner blends;
      // the defect this guards against measured 1.25mm.
      expect(worstRailInterference(bin, lid, lidZOffset(params))).toBeLessThan(
        RAIL_ENGAGEMENT_CEILING + 0.05
      );

      if (c.expectAnchorRails !== undefined) {
        const { railPlacements } = await import('@/shared/utils/lidRailPlan');
        const { resolveLidInputs } = await import('@/shared/utils/lidInputs');
        const anchorRotation = c.edges === 'front' ? 180 : 0;
        const onAnchorWall = railPlacements(resolveLidInputs(params)).filter(
          (p) => p.rotationDeg === anchorRotation
        );
        expect(onAnchorWall).toHaveLength(c.expectAnchorRails);
      }
    },
    300000
  );

  it('the probe can see a real clash', async () => {
    // Control for the assertions above. Builds the pre-fix pairing by
    // hand: a bin WITH tabs, and a lid generated as though they were not there
    // (which is what the old code did once it dropped the conflicting side).
    // If the probe stops finding either solid, or `lidZOffset` drifts, every
    // other case in this file passes while guarding nothing.
    const { generateLid } = await import('./lidOrchestrator');
    const params = makeParams({
      name: 'control',
      depth: 3,
      coverage: 100,
      edges: 'back',
      tabDepth: 12,
      support: 'bracket',
    });
    const bin = getGenerateBin()(params, undefined, false);
    const blindLid = generateLid({
      ...params,
      label: { ...params.label, enabled: false },
    });
    if (!bin) throw new Error('expected the bin to build');
    if (!blindLid) throw new Error('expected the lid to build');

    // 1.21mm, against the 0.30mm a clean bin of this shape reads. It was 2.5mm
    // before the rail was reshaped to hook the lip: the shelf fouls the rail's
    // body, and the new body is shallower, so the same defect now shows up
    // smaller. Stated against the plain-bin floor rather than the ceiling for
    // that reason — the ceiling has to cover asymmetric overhang, which is a
    // larger number than this clash produces.
    expect(worstRailInterference(bin, blindLid, lidZOffset(params))).toBeGreaterThan(
      RAIL_ENGAGEMENT_FLOOR + 0.5
    );
  }, 300000);

  it('the probe can see a clash with a shelf raised into a collar', async () => {
    // Control for the collar cases: their shelf must reach the rail band, or
    // they pass with nothing to clear.
    const { generateLid } = await import('./lidOrchestrator');
    const params = makeParams({
      name: 'collar control',
      depth: 3,
      coverage: 100,
      edges: 'back',
      tabDepth: 12,
      support: 'bracket',
      collar: 4,
    });
    const bin = getGenerateBin()(params, undefined, false);
    const blindLid = generateLid({ ...params, label: { ...params.label, enabled: false } });
    if (!bin) throw new Error('expected the bin to build');
    if (!blindLid) throw new Error('expected the lid to build');
    expect(worstRailInterference(bin, blindLid, lidZOffset(params))).toBeGreaterThan(
      RAIL_ENGAGEMENT_FLOOR + 0.5
    );
  }, 300000);
});
