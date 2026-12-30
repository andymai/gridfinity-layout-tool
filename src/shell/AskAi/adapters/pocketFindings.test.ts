import { beforeEach, describe, expect, it } from 'vitest';
import { addedFindings } from '@/agent/changes/findingDiff';
import { checkFinding } from '@/agent/contract';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { resetAllStores } from '@/test/testUtils';
import { cutoutRules } from './cutoutRules';
import { DESIGN_RULES } from './designerChanges';
import { pocketFindingMembers, pocketFindings } from '@/features/bin-designer/utils/pocketFindings';

type Settings = Record<string, unknown>;

const pocket = (id: string, x: number, y: number, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout(id, 'rectangle', x, y, 20, 20),
  ...extra,
});

const design = (cutouts: Cutout[]): BinParams => {
  useDesignerStore.getState().setParams({
    ...DEFAULT_BIN_PARAMS,
    cellMask: undefined,
    width: 3,
    depth: 2,
    height: 6,
    style: 'solid',
    // A flat base, so the floor under a pocket is the fill alone.
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true, stackingLip: false },
    cutouts,
  } as never);
  return useDesignerStore.getState().params;
};

const fill = (): number => cutoutDepthFrame(design([])).fillDepthMm;

const corner = (x: number, y: number) => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});
const square = (x0: number, y0: number, x1: number, y1: number) => [
  corner(x0, y0),
  corner(x1, y0),
  corner(x1, y1),
  corner(x0, y1),
];

beforeEach(() => {
  resetAllStores();
});

describe('pocketFindings', () => {
  it('finds nothing on a floor that prints well, nor on a bin that is not solid', () => {
    expect(pocketFindings(design([pocket('a', 10, 10), pocket('b', 50, 10)]))).toEqual([]);
    const hollow = { ...design([pocket('a', 10, 10), pocket('b', 15, 10)]) };
    expect(pocketFindings({ ...hollow, base: { ...hollow.base, solid: false } })).toEqual([]);
  });

  it('finds pockets closer than the keep-apart gap, as the pocket checks of the editor list them', () => {
    const live = design([
      pocket('a', 10, 10, { label: 'Pliers' }),
      pocket('b', 33, 10),
      pocket('c', 80, 2),
    ]);
    const params: BinParams = {
      ...live,
      cutoutConfig: {
        ...live.cutoutConfig,
        spacing: { keepApart: true, gapMm: 5, measureFrom: 'hole' },
      },
    };
    // The print checks pass a 3 mm wall of plastic. The 5 mm gap is the maker's own rule.
    const findings = pocketFindings(params);
    expect(findings).toContainEqual({
      code: 'pocketsTooClose',
      severity: 'warning',
      count: 2,
      mm: 3,
      names: ['Pliers', 'b'],
    });
    expect(findings).toContainEqual({
      code: 'pocketNearWall',
      severity: 'warning',
      count: 1,
      mm: 2,
      names: ['c'],
    });
    expect(pocketFindings(live).map((finding) => finding.code)).toEqual([]);
  });

  it('finds a keep-apart overlap and a reach past the wall line as such, not as a gap of 0 mm', () => {
    const live = design([
      pocket('a', 10, 10, { label: 'Pliers' }),
      pocket('b', 28, 10),
      pocket('c', 80, 0.5, { chamferWidth: 2 }),
    ]);
    const params: BinParams = {
      ...live,
      cutoutConfig: {
        ...live.cutoutConfig,
        spacing: { keepApart: true, gapMm: 1, measureFrom: 'feature' },
      },
    };
    const findings = pocketFindings(params);
    expect(findings).toContainEqual({
      code: 'pocketsOverlap',
      severity: 'warning',
      count: 2,
      mm: 2,
      names: ['Pliers', 'b'],
    });
    expect(findings).toContainEqual({
      code: 'pocketPastWall',
      severity: 'warning',
      count: 1,
      mm: 1.5,
      names: ['c'],
    });
    expect(findings.map((finding) => finding.code)).not.toContain('pocketsTooClose');
    expect(findings.map((finding) => finding.code)).not.toContain('pocketNearWall');
    for (const found of findings) expect(checkFinding.safeParse(found).success).toBe(true);
  });

  it('keeps each pocket id with its own margin, a reach as negative', () => {
    const live = design([
      pocket('a', 10, 10, { label: 'Pliers' }),
      pocket('b', 28, 10),
      pocket('c', 80, 0.5, { chamferWidth: 2 }),
    ]);
    const params: BinParams = {
      ...live,
      cutoutConfig: {
        ...live.cutoutConfig,
        spacing: { keepApart: true, gapMm: 1, measureFrom: 'feature' },
      },
    };
    const membered = pocketFindingMembers(params);
    expect(membered.map((one) => one.finding)).toEqual(pocketFindings(params));
    expect(membered).toContainEqual(
      expect.objectContaining({
        members: [
          { id: 'a', mm: expect.closeTo(-2, 9) },
          { id: 'b', mm: expect.closeTo(-2, 9) },
        ],
      })
    );
    expect(membered).toContainEqual(
      expect.objectContaining({ members: [{ id: 'c', mm: expect.closeTo(-1.5, 9) }] })
    );
  });

  describe('compared by addedFindings', () => {
    const apart = (bx: number): BinParams => {
      const live = design([pocket('a', 10, 10), pocket('b', bx, 10)]);
      return {
        ...live,
        cutoutConfig: {
          ...live.cutoutConfig,
          spacing: { keepApart: true, gapMm: 5, measureFrom: 'hole' },
        },
      };
    };

    it('marks a gap that shrinks within the hundredths shown', () => {
      const before = pocketFindingMembers(apart(33.003));
      const after = pocketFindingMembers(apart(33.001));
      expect(after.map((one) => one.finding)).toEqual(before.map((one) => one.finding));
      expect(addedFindings(before, after).map((one) => one.finding.code)).toEqual([
        'pocketsTooClose',
      ]);
    });

    it('does not mark float noise that tips the shown gap across a half-hundredth', () => {
      const before = pocketFindingMembers(apart(33.0050000001));
      const after = pocketFindingMembers(apart(33.0049999999));
      expect(before[0]?.finding.mm).toBe(3.01);
      expect(after[0]?.finding.mm).toBe(3);
      expect(addedFindings(before, after)).toEqual([]);
    });
  });

  it('gives the deepest overlap of several as the worst', () => {
    const live = design([
      pocket('a', 10, 10),
      pocket('b', 28, 10),
      pocket('c', 60, 10),
      pocket('d', 75, 10),
    ]);
    const [overlap] = pocketFindings({
      ...live,
      cutoutConfig: {
        ...live.cutoutConfig,
        spacing: { keepApart: true, gapMm: 1, measureFrom: 'feature' },
      },
    }).filter((finding) => finding.code === 'pocketsOverlap');
    expect(overlap).toMatchObject({ count: 4, mm: 5 });
  });

  it('gives the same findings with and without the members', () => {
    const live = design([
      pocket('a', 10, 10, { label: 'M4', labelMode: 'socket', textAnchor: 'center' }),
      pocket('b', 28, 10),
      pocket('c', 60, 10, { cutDepth: 500 }),
      pocket('d', 10_000, 10),
    ]);
    const params = {
      ...live,
      cutoutConfig: {
        ...live.cutoutConfig,
        spacing: { keepApart: true, gapMm: 1, measureFrom: 'feature' as const },
      },
    };
    const findings = pocketFindings(params);
    expect(findings.length).toBeGreaterThan(2);
    expect(findings).toEqual(pocketFindingMembers(params).map((one) => one.finding));
  });

  it("words each kind of the editor's checks once, with a count, the worst mm and the names", () => {
    const params = design([
      pocket('a', 10, 10, { label: 'Pliers' }),
      pocket('b', 30.5, 10),
      pocket('c', 110, 10),
    ]);
    const findings = pocketFindings(params);
    // One pair, so two pockets: the count is the pockets that the names list.
    expect(findings).toContainEqual({
      code: 'pocketThinWall',
      severity: 'warning',
      count: 2,
      mm: 0.5,
      names: ['Pliers', 'b'],
    });
    expect(findings).toContainEqual(
      expect.objectContaining({ code: 'pocketOffFloor', severity: 'problem', names: ['c'] })
    );
  });

  it('finds pockets that meet, cuts that stop short, and leaves hidden pockets out', () => {
    const findings = pocketFindings(
      design([
        // Two rounds 0.4 mm apart as drawn, which their clearances join.
        pocket('a', 10, 10, { shape: 'circle', clearance: 3 }),
        pocket('b', 30.4, 10, { shape: 'circle', clearance: 3 }),
        pocket('deep', 60, 10, { cutDepth: fill() + 5 }),
        pocket('gone', 200, 10, { hidden: true }),
      ])
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ code: 'pocketsMeet', severity: 'problem', count: 2 })
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ code: 'pocketCutShort', names: ['deep'] })
    );
    expect(JSON.stringify(findings)).not.toContain('gone');
  });

  it('names the label sockets that the board skips, as its plan does', () => {
    const params = design([
      pocket('a', 10, 10, { label: 'M4', labelMode: 'socket', textAnchor: 'center' }),
      pocket('b', 60, 10, { label: 'M5', labelMode: 'socket' }),
    ]);
    const skipped = pocketFindings(params).find((f) => f.code === 'pocketSocketSkipped');
    expect(skipped).toEqual({
      code: 'pocketSocketSkipped',
      severity: 'warning',
      count: 1,
      names: ['M4'],
    });
    expect(checkFinding.safeParse(skipped).success).toBe(true);
  });

  it('finds no shortfall on a cut through a socketed base', () => {
    useDesignerStore.getState().setParams({
      ...DEFAULT_BIN_PARAMS,
      cellMask: undefined,
      width: 3,
      depth: 2,
      height: 6,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false },
      cutouts: [pocket('through', 60, 10, { depthMode: 'through' })],
    } as never);
    const findings = pocketFindings(useDesignerStore.getState().params);
    expect(findings).not.toContainEqual(expect.objectContaining({ code: 'pocketCutShort' }));
  });

  // The fixes that the editor's check list offers, each with a pocket that needs it.
  const fixable: [string, string, () => Cutout][] = [
    ['pocketThinFloor', 'floor', () => pocket('a', 10, 10, { cutDepth: fill() - 0.5 })],
    [
      'pocketThinIsland',
      'island',
      () =>
        pocket('a', 10, 10, {
          shape: 'path',
          width: 50,
          depth: 30,
          cutDepth: 5,
          clearance: 0.4,
          chamferWidth: 0.5,
          path: square(10, 10, 60, 40),
          holes: [square(20, 15, 30, 35), square(40, 15, 42, 35)],
        }),
    ],
  ];

  it.each(fixable)(
    'clears %s once applyFix applies the fix, through the same checks',
    (code, kind, make) => {
      const params = design([make()]);
      expect(pocketFindings(params).map((finding) => finding.code)).toContain(code);
      const fixed = prepareCutoutChanges(
        params as unknown as Settings,
        { summary: 'Fix it', set: [{ path: 'applyFix.1', value: { id: 'a' } }] },
        cutoutRules(DESIGN_RULES)
      );
      if (fixed.kind !== 'preview') throw new Error(JSON.stringify(fixed));
      expect(fixed.changes.find((change) => change.path === 'applyFix.1')).toEqual({
        path: 'applyFix.1',
        from: null,
        to: { kind: 'applyFix', fix: kind },
      });
      const after = pocketFindings(fixed.params as unknown as BinParams);
      expect(after.map((finding) => finding.code)).not.toContain(code);
      // Measured apart from the checks: the floor under the fixed pocket.
      if (kind === 'floor') {
        const [cut] = (fixed.params as unknown as BinParams).cutouts;
        expect(fill() - cut.cutDepth).toBeGreaterThanOrEqual(1.2 - 1e-6);
      }
    }
  );

  // A path pocket with thin islands, over a thin floor: two fixes, each on its own button.
  const both = () =>
    pocket('a', 10, 10, {
      shape: 'path',
      width: 50,
      depth: 30,
      cutDepth: fill() - 0.5,
      clearance: 0.4,
      chamferWidth: 0.5,
      path: square(10, 10, 60, 40),
      holes: [square(20, 15, 30, 35), square(40, 15, 42, 35)],
    });
  const fix = (value: unknown, params: BinParams) =>
    prepareCutoutChanges(
      params as unknown as Settings,
      { summary: 'Fix it', set: [{ path: 'applyFix.1', value }] },
      cutoutRules(DESIGN_RULES)
    );

  it('asks which fix when a pocket has two, and applies the one named', () => {
    const params = design([both()]);
    expect(fix({ id: 'a' }, params)).toMatchObject({
      kind: 'refused',
      data: { path: 'applyFix.1', reason: expect.stringContaining('floor and island') },
    });
    const floored = fix({ id: 'a', kind: 'floor' }, params);
    if (floored.kind !== 'preview') throw new Error(JSON.stringify(floored));
    const codes = pocketFindings(floored.params as unknown as BinParams).map((f) => f.code);
    expect(codes).not.toContain('pocketThinFloor');
    expect(codes).toContain('pocketThinIsland');
    expect(fix({ id: 'a', kind: 'island' }, params)).toMatchObject({ kind: 'preview' });
  });

  it('names the form with a kind when a plain id has two fixes', () => {
    const params = design([both()]);
    const plain = fix('a', params);
    expect(plain).toMatchObject({
      kind: 'refused',
      data: { path: 'applyFix.1', reason: expect.stringContaining('floor and island') },
    });
    expect(plain).toMatchObject({ data: { reason: expect.stringContaining('{id, kind}') } });
    expect(plain).toEqual(fix({ id: 'a' }, params));
  });

  it('refuses a fix that would leave its own finding, as on a fill too thin for it', () => {
    const params = design([pocket('a', 10, 10, { cutDepth: 1 })]);
    // A fill of 1.5 mm: the fix cuts no shallower than 0.5 mm, so 1 mm of floor stays.
    const topOffset = params.cutoutConfig.topOffset + fill() - 1.5;
    const thin = { ...params, cutoutConfig: { ...params.cutoutConfig, topOffset } };
    expect(pocketFindings(thin).map((f) => f.code)).toContain('pocketThinFloor');
    expect(fix({ id: 'a' }, thin)).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('would still') },
    });
  });

  it('fixes a floor held to its depth from below, and a split side held so, once the depth follows', () => {
    const floored = pocket('a', 10, 10, {
      depthMode: 'floor',
      floorMm: 0.6,
      cutDepth: fill() - 0.6,
    });
    const line = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 } };
    const side = pocket('b', 50, 10, {
      split: { ...line, cutDepth: fill() - 0.6, depthMode: 'floor' as const, floorMm: 0.6 },
    });
    for (const [id, cutouts] of [
      ['a', [floored]],
      ['b', [side]],
    ] as const) {
      const fixed = fix({ id }, design([...cutouts]));
      if (fixed.kind !== 'preview') throw new Error(JSON.stringify(fixed));
      const codes = pocketFindings(fixed.params as unknown as BinParams).map((f) => f.code);
      expect(codes).not.toContain('pocketThinFloor');
    }
  });

  it('lets a second fix see the first, where the floor is held from below', () => {
    const held = {
      ...both(),
      depthMode: 'floor' as const,
      floorMm: 0.6,
      cutDepth: fill() - 0.6,
    };
    const fixed = prepareCutoutChanges(
      design([held]) as unknown as Settings,
      {
        summary: 'Fix both',
        set: [
          { path: 'applyFix.1', value: { id: 'a', kind: 'floor' } },
          { path: 'applyFix.2', value: { id: 'a' } },
        ],
      },
      cutoutRules(DESIGN_RULES)
    );
    if (fixed.kind !== 'preview') throw new Error(JSON.stringify(fixed));
    const codes = pocketFindings(fixed.params as unknown as BinParams).map((f) => f.code);
    expect(codes).not.toContain('pocketThinFloor');
    expect(codes).not.toContain('pocketThinIsland');
  });

  it('names the pockets of a 3D model whose outline is not on this device, rather than pass them', () => {
    const params = design([pocket('m', 10, 10, { shape: 'mesh', meshId: 'ref' })]);
    const missing = {
      ...params,
      meshAssets: {
        ref: {
          name: 'Drill',
          hash: 'h-not-here',
          triangleCount: 12,
          sizeMm: { x: 20, y: 20, z: 5 },
          bytes: 100,
        },
      },
    } as unknown as BinParams;
    expect(pocketFindings(missing)).toContainEqual(
      expect.objectContaining({ code: 'pocketsUnchecked', count: 1, names: ['m'] })
    );
    // An inline model kept with no outline gives the checks nothing to measure either.
    const empty = {
      ...params,
      meshAssets: {
        ref: {
          name: 'Drill',
          data: '',
          triangleCount: 12,
          sizeMm: { x: 20, y: 20, z: 5 },
          outlines: [],
        },
      },
    } as unknown as BinParams;
    expect(pocketFindings(empty)).toContainEqual(
      expect.objectContaining({ code: 'pocketsUnchecked', names: ['m'] })
    );
  });

  it('refuses a fix for a pocket that the checks find nothing on', () => {
    const params = design([pocket('a', 10, 10)]);
    expect(
      prepareCutoutChanges(
        params as unknown as Settings,
        { summary: 'Fix it', set: [{ path: 'applyFix.1', value: { id: 'a' } }] },
        cutoutRules(DESIGN_RULES)
      )
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'applyFix.1', reason: expect.stringContaining('offer no fix') },
    });
  });
});
