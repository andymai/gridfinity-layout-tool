import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  DEFAULT_PULL_TAB,
  activePullTab,
  planPullTab,
  planPullTabs,
  pullTabBuildsAny,
  resolvePullTab,
  resolvePullTabWalls,
  pullTabWallFields,
  pullTabWallInset,
  pullTabUnavailableReason,
  pullTabInRimShell,
} from './pullTabPlan';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { cutoutInterior } from './binDimensions';
import type { BinParams, PullTabConfig, PullTabWall } from '@/shared/types/bin';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import { PULL_TAB_CENTER_MARGIN_MM } from './pullTabCenterPlan';
import { DEFAULT_WALL_LABEL_SLOTS } from './wallLabelSlotPlan';

describe('pull tab planning and saved designs', () => {
  const p = { ...DEFAULT_BIN_PARAMS, pullTab: { ...DEFAULT_PULL_TAB, enabled: true } };
  it('keeps old designs unchanged and preserves customized tabs on load', () => {
    expect(activePullTab(DEFAULT_BIN_PARAMS)).toBeNull();
    expect(migrateParams(p).pullTab).toEqual(p.pullTab);
    const legacyTab = Object.fromEntries(
      Object.entries(p.pullTab).filter(
        ([key]) =>
          key !== 'recessBorder' &&
          key !== 'recessInsideRadius' &&
          key !== 'backRecess' &&
          key !== 'widthMode' &&
          key !== 'widthPercent'
      )
    );
    expect(resolvePullTab(legacyTab)).toEqual(p.pullTab);
  });
  it('keeps wall and tab at least as thick as the general wall', () => {
    const thin = { ...p, pullTab: { ...p.pullTab, thickness: 0.4 } };
    expect(planPullTab(thin, 35, 1.2)?.thickness).toBe(p.wallThickness);
    expect(pullTabWallInset(thin)).toEqual({ front: 0, back: 0, left: 0, right: 0 });
    expect(planPullTab({ ...thin, wallThickness: 0.4 }, 35, 0.4)?.recessDepth).toBe(0);
  });
  it('allows 2 mm fillets in a shallow recess without deepening the cut', () => {
    const plan = planPullTab(
      {
        ...p,
        pullTab: { ...p.pullTab, backRecess: true, recessEdgeRadius: 2, recessInsideRadius: 2 },
      },
      35,
      1.2
    );
    expect(plan?.recessEdgeRadius).toBe(2);
    expect(plan?.recessInsideRadius).toBe(2);
    expect(plan?.recessDepth).toBe(1);
    expect(plan?.recessHeight).toBe(7);
  });
  it('fits larger tab curves without increasing the tab height', () => {
    const plan = planPullTab(
      { ...p, pullTab: { ...p.pullTab, topRadius: 10, rootRadius: 10 } },
      35,
      1.2
    );
    expect(plan?.topRadius).toBe(10);
    expect(plan?.rootRadius).toBe(10);
    expect(plan?.height).toBe(12);
    expect(plan?.width).toBe(50);
  });
  it('scales percent width with the selected wall and preserves mm designs', () => {
    const percent = {
      ...p,
      pullTab: { ...p.pullTab, widthMode: 'percent' as const, widthPercent: 50 },
    };
    expect(planPullTab({ ...percent, width: 2 }, 35, 1.2)?.width).toBe(37);
    expect(planPullTab({ ...percent, width: 3 }, 35, 1.2)?.width).toBe(58);
    expect(
      planPullTab({ ...percent, depth: 3, pullTab: { ...percent.pullTab, wall: 'depth' } }, 35, 1.2)
        ?.width
    ).toBe(58);
    expect(planPullTab({ ...p, width: 3 }, 35, 1.2)?.width).toBe(50);
    expect(resolvePullTab({ width: 55 }).widthMode).toBe('mm');
  });
  it('limits two matching recesses to leave a 0.8 mm middle wall', () => {
    for (const thickness of [0.4, 1.6, 3, 4]) {
      const plan = planPullTab(
        {
          ...p,
          wallThickness: 0.4,
          pullTab: { ...p.pullTab, thickness, backRecess: true, recessDepth: 3.2 },
        },
        35,
        0.4
      );
      expect(plan).not.toBeNull();
      if (!plan) continue;
      expect(plan.thickness - 2 * plan.recessDepth).toBeGreaterThanOrEqual(
        Math.min(thickness, 0.8) - 1e-8
      );
      expect(plan.recessDepth).toBeCloseTo(Math.max(0, (thickness - 0.8) / 2));
    }
  });
  it('fits independent inside and outside fillets within the pocket', () => {
    for (const recessDepth of [0, 0.1, 1, 3.2]) {
      for (const recessHeight of [1, 7, 80]) {
        const plan = planPullTab(
          {
            ...p,
            pullTab: {
              ...p.pullTab,
              recessDepth,
              recessHeight,
              recessInsideRadius: 3.2,
              recessEdgeRadius: 1.5,
            },
          },
          35,
          1.2
        );
        expect(plan).not.toBeNull();
        if (!plan) continue;
        const combined = plan.recessEdgeRadius + plan.recessInsideRadius;
        expect(combined * (1 - Math.cos(plan.recessBlendAngle))).toBeLessThanOrEqual(
          plan.recessDepth + 1e-8
        );
        expect(plan.recessBlendWidth * 2).toBeLessThan(plan.recessHeight);
        expect(plan.recessBlendWidth * 2).toBeLessThan(plan.recessWidth);
        expect(plan.recessInsideRadius).toBeGreaterThanOrEqual(0);
      }
    }
    const sharp = planPullTab({ ...p, pullTab: { ...p.pullTab, recessInsideRadius: 0 } }, 35, 1.2);
    expect(sharp?.recessInsideRadius).toBe(0);
    expect(sharp?.recessEdgeRadius).toBe(0.4);
  });
  it('keeps the top and both straight side borders equal', () => {
    const plan = planPullTab(p, 35, 1.2);
    expect(plan).not.toBeNull();
    if (!plan) return;
    const topBorder = 35 + plan.height - plan.recessTop;
    const sideBorder =
      plan.width / 2 - plan.tabShoulderRun + plan.tabCornerRise - plan.recessWidth / 2;
    expect(sideBorder).toBeCloseTo(topBorder);
    expect(plan.recessRadius).toBeGreaterThanOrEqual(plan.topRadius - topBorder);
  });
  it('keeps matched borders and closed corners for narrow tabs and shallow recesses', () => {
    for (const width of [12, 50, 500]) {
      for (const height of [3, 12, 40]) {
        for (const recessHeight of [1, 7, 80]) {
          for (const recessBorder of [0.8, 1.2, 4, 20]) {
            const plan = planPullTab(
              {
                ...p,
                pullTab: {
                  ...p.pullTab,
                  width,
                  height,
                  recessHeight,
                  recessBorder,
                  topRadius: 20,
                  rootRadius: 20,
                },
              },
              35,
              1.2
            );
            expect(plan).not.toBeNull();
            if (!plan) continue;
            expect(plan.recessWidth).toBeGreaterThanOrEqual(2);
            expect(plan.recessHeight).toBeGreaterThan(0);
            expect(plan.recessBorder).toBeGreaterThanOrEqual(0.8);
            expect(
              plan.width / 2 - plan.tabShoulderRun + plan.tabCornerRise - plan.recessWidth / 2
            ).toBeCloseTo(plan.recessBorder);
            expect(35 + plan.height - plan.recessTop).toBeCloseTo(plan.recessBorder);
            expect(plan.recessRadius + plan.recessBorder + 1e-8).toBeGreaterThanOrEqual(
              plan.tabCornerRise
            );
          }
        }
      }
    }
  });
  it('clamps corrupt imported values and keeps a solid rear skin', () => {
    expect(resolvePullTab({ thickness: 99, height: Number.NaN, wall: 'unknown' })).toMatchObject({
      thickness: 4,
      height: 12,
      wall: 'width',
    });
    const plan = planPullTab(
      { ...p, pullTab: { ...p.pullTab, recessDepth: 3.2, recessHeight: 80 } },
      35,
      1.2
    );
    expect(plan?.recessDepth).toBeCloseTo(2.2);
    expect((plan?.recessTop ?? 0) - (plan?.recessHeight ?? 0)).toBeCloseTo(2);
  });
});

describe('pull tabs on more than one wall', () => {
  const p = { ...DEFAULT_BIN_PARAMS, pullTab: { ...DEFAULT_PULL_TAB, enabled: true } };
  const on = (...walls: PullTabWall[]) => ({
    ...p,
    pullTab: resolvePullTab({ ...p.pullTab, ...pullTabWallFields(walls) }),
  });

  it('reads a saved width or depth wall as the front or right wall it built on', () => {
    expect(resolvePullTabWalls({ wall: 'width' })).toEqual(['front']);
    expect(resolvePullTabWalls({ wall: 'depth' })).toEqual(['right']);
    for (const wall of ['width', 'depth'] as const) {
      const saved = { ...DEFAULT_PULL_TAB, enabled: true, wall };
      const loaded = migrateParams({ ...p, pullTab: saved }).pullTab;
      expect(JSON.stringify(loaded)).toBe(JSON.stringify(saved));
      expect(loaded).not.toHaveProperty('walls');
    }
  });

  it('writes the front or right alone the way designs saved before walls did', () => {
    expect(pullTabWallFields(['front'])).toEqual({ wall: 'width' });
    expect(pullTabWallFields(['right'])).toEqual({ wall: 'depth' });
    const visited = resolvePullTab({
      ...resolvePullTab({ ...p.pullTab, ...pullTabWallFields(['front', 'right']) }),
      ...pullTabWallFields(['front']),
      walls: undefined,
    });
    expect(JSON.stringify(visited)).toBe(JSON.stringify(resolvePullTab(p.pullTab)));
  });

  it('stores every other selection in one canonical order', () => {
    expect(pullTabWallFields(['back'])).toEqual({ wall: 'width', walls: ['back'] });
    expect(pullTabWallFields(['left'])).toEqual({ wall: 'depth', walls: ['left'] });
    expect(pullTabWallFields(['right', 'left', 'front'])).toEqual({
      wall: 'width',
      walls: ['front', 'left', 'right'],
    });
    expect(JSON.stringify(resolvePullTab({ ...p.pullTab, walls: ['right', 'back'] }))).toBe(
      JSON.stringify(resolvePullTab({ ...p.pullTab, walls: ['back', 'right'], wall: 'depth' }))
    );
  });

  it('ignores unknown and repeated walls, falling back to the saved wall', () => {
    const corrupt = { wall: 'depth', walls: ['left', 'left', 'roof'] } as unknown as Parameters<
      typeof resolvePullTabWalls
    >[0];
    expect(resolvePullTabWalls(corrupt)).toEqual(['left']);
    const empty = { wall: 'depth', walls: ['roof'] } as unknown as Parameters<
      typeof resolvePullTabWalls
    >[0];
    expect(resolvePullTabWalls(empty)).toEqual(['right']);
    expect(resolvePullTab({ ...p.pullTab, walls: 'front' })).not.toHaveProperty('walls');
  });

  it('plans one tab per wall, each sized from its own wall length', () => {
    const percent = {
      ...on('front', 'back', 'left', 'right'),
      width: 2,
      depth: 3,
    };
    const tabs = planPullTabs(
      { ...percent, pullTab: { ...percent.pullTab, widthMode: 'percent', widthPercent: 50 } },
      35,
      1.2
    );
    expect(tabs.map((tab) => [tab.side, tab.width])).toEqual([
      ['front', 37],
      ['back', 37],
      ['left', 58],
      ['right', 58],
    ]);
    expect(planPullTabs({ ...p, pullTab: { ...p.pullTab, enabled: false } }, 35, 1.2)).toEqual([]);
  });

  it('refuses tabs whose thickened walls would close the cavity', () => {
    const narrow = (...walls: PullTabWall[]) => ({
      ...on(...walls),
      width: 2,
      depth: 0.5,
      gridUnitMm: 16,
      wallThickness: 1.6,
      pullTab: resolvePullTab({ ...on(...walls).pullTab, thickness: 4 }),
    });
    expect(pullTabUnavailableReason(narrow('front'))).toBeUndefined();
    expect(pullTabUnavailableReason(narrow('front', 'back'))).toBe('binDesigner.pullTab.noRoom');
    expect(pullTabUnavailableReason(narrow('left', 'right'))).toBeUndefined();
  });

  it('skips the tab on a wall too short for one, keeping the others', () => {
    const narrow = { ...on('front', 'left'), width: 0.5 };
    expect(planPullTabs(narrow, 35, 1.2).map((tab) => tab.side)).toEqual(['left']);
  });

  it('thickens each chosen wall inward and centres the cavity between them', () => {
    const thick = (...walls: PullTabWall[]) => {
      const params = on(...walls);
      return {
        inset: pullTabWallInset(params),
        ui: cutoutInterior(params),
      };
    };
    const plain = cutoutInterior({ ...p, pullTab: undefined });
    const extra = DEFAULT_PULL_TAB.thickness - p.wallThickness;
    const opposite = thick('front', 'back');
    expect(opposite.inset).toEqual({ front: extra, back: extra, left: 0, right: 0 });
    expect(opposite.ui.innerD).toBeCloseTo(plain.innerD - 2 * extra);
    expect(opposite.ui.innerW).toBeCloseTo(plain.innerW);
    expect(opposite.ui.offsetY).toBeCloseTo(0);
    const adjacent = thick('back', 'left');
    expect(adjacent.ui.offsetX).toBeCloseTo(extra / 2);
    expect(adjacent.ui.offsetY).toBeCloseTo(-extra / 2);
    const all = thick('front', 'back', 'left', 'right');
    expect(all.ui.innerW).toBeCloseTo(plain.innerW - 2 * extra);
    expect(all.ui.innerD).toBeCloseTo(plain.innerD - 2 * extra);
    expect([all.ui.offsetX, all.ui.offsetY]).toEqual([0, 0]);
    expect(activePullTab(on('back'))?.walls).toEqual(['back']);
  });
});

describe('pull tabs beside other wall features', () => {
  const p: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    pullTab: { ...DEFAULT_PULL_TAB, enabled: true },
  };

  it('keeps a front tab unchanged with text on the back wall, also in a stored design', () => {
    const labelled: BinParams = { ...p, surfaceText: { walls: { back: 'Screws' } } };
    expect(activePullTab(labelled)).not.toBeNull();
    expect(planPullTabs(labelled, 35, 1.2)).toEqual(planPullTabs(p, 35, 1.2));
    expect(activePullTab(migrateParams(labelled))).toEqual(activePullTab(p));
  });

  it.each(['front', 'back', 'left', 'right'] as const)(
    'keeps a center tab with text on the %s wall',
    (wall) => {
      const tray: BinParams = {
        ...p,
        compartments: { ...p.compartments, cols: 2, rows: 1, cells: [0, 1] },
        pullTab: resolvePullTab({ ...p.pullTab, walls: ['center'] }),
        surfaceText: { walls: { [wall]: 'Screws' } },
      };
      expect(planPullTabs(tray, 35, 1.2).map((plan) => plan.side)).toEqual(['center']);
    }
  );

  it.each<[string, Partial<BinParams>]>([
    ['wall cutouts', { walls: { ...p.walls, enabled: true } }],
    ['handles', { handles: { ...p.handles, enabled: true } }],
    ['a wall pattern', { wallPattern: { ...p.wallPattern, enabled: true } }],
    ['label slots', { wallLabelSlots: { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true } }],
  ])('still blocks the tab with %s', (_name, feature) => {
    expect(pullTabUnavailableReason({ ...p, ...feature })).toBe(
      'binDesigner.pullTab.needsPlainWall'
    );
  });

  it('names the low front when it blocks the tab', () => {
    const lowFront = { side: 'back', heightMm: 10, angleDeg: 45 } as const;
    expect(pullTabUnavailableReason({ ...p, lowFront })).toBe('binDesigner.pullTab.lowFront');
  });
});

describe('a pull tab on the center divider', () => {
  const tray = (more: Partial<BinParams> = {}): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width: 4,
    depth: 2,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 4, rows: 1, cells: [0, 1, 2, 3] },
    pullTab: resolvePullTab({ ...DEFAULT_PULL_TAB, enabled: true, walls: ['center'] }),
    ...more,
  });

  it('stores the center like any other wall, and its axis only while it is chosen', () => {
    expect(pullTabWallFields(['center'])).toEqual({ wall: 'width', walls: ['center'] });
    expect(pullTabWallFields(['center', 'front'])).toEqual({
      wall: 'width',
      walls: ['front', 'center'],
    });
    expect(resolvePullTab({ walls: ['center'], centerAxis: 'depth' }).centerAxis).toBe('depth');
    expect(resolvePullTab({ walls: ['center'], centerAxis: 'up' })).not.toHaveProperty(
      'centerAxis'
    );
    expect(resolvePullTab({ walls: ['center'], centerAxis: 'width' })).not.toHaveProperty(
      'centerAxis'
    );
    expect(resolvePullTab({ walls: ['front', 'back'], centerAxis: 'depth' })).not.toHaveProperty(
      'centerAxis'
    );
  });

  it('leaves the wall tabs and the rim shell alone when only the center tab changes', () => {
    const grid = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 2, cells: [0, 1, 2, 3] };
    const at = (walls: PullTabWall[], more: Partial<PullTabConfig> = {}) =>
      tray({
        compartments: grid,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false, rimFillet: true },
        pullTab: resolvePullTab({
          ...DEFAULT_PULL_TAB,
          enabled: true,
          ...pullTabWallFields(walls),
          ...more,
        }),
      });
    const front = (p: BinParams) => planPullTabs(p, 30, 1.2).find((plan) => plan.side === 'front');
    expect(front(at(['front', 'center']))).toEqual(front(at(['front'])));
    expect(front(at(['front', 'center']))).toEqual(
      front(at(['front', 'center'], { centerAxis: 'depth' }))
    );
    expect(pullTabInRimShell(at(['front', 'center']))).toBe(true);
    expect(pullTabInRimShell(at(['center']))).toBe(false);
  });

  it('plans a tab as wide as the parallel walls allow, thickened from the floor up', () => {
    const p = tray();
    const [plan] = planPullTabs(p, 30, 1.2);
    expect(plan).toMatchObject({ side: 'center', axis: 'depth', centerAt: 0.5 });
    expect(plan.thickness).toBe(DEFAULT_PULL_TAB.thickness);
    expect(plan.embed).toBe(30);
    expect(plan.margin).toBe(PULL_TAB_CENTER_MARGIN_MM);
    const thick = tray({
      compartments: { ...tray().compartments, thickness: 3.5 },
    });
    expect(planPullTabs(thick, 30, 1.2)[0]?.thickness).toBe(3.5);
    const percent = tray({
      pullTab: resolvePullTab({ ...tray().pullTab, widthMode: 'percent', widthPercent: 100 }),
    });
    expect(planPullTabs(percent, 30, 1.2)[0]?.width).toBe(2 * 42 - 10);
  });

  it('keeps its recesses above the rim, where shelves and scoops cannot reach', () => {
    const deep = tray({
      pullTab: resolvePullTab({ ...tray().pullTab, recessHeight: 80, recessDepth: 3.2 }),
    });
    const [plan] = planPullTabs(deep, 30, 1.2);
    expect(plan.recessTop - plan.recessHeight).toBeGreaterThanOrEqual(30 + 0.8 - 1e-9);
    const [wall] = planPullTabs(
      { ...deep, pullTab: resolvePullTab({ ...deep.pullTab, walls: undefined }) },
      30,
      1.2
    );
    expect(wall.recessTop - wall.recessHeight).toBeLessThan(30);
  });

  it('builds nothing on the center when no divider can carry it, and thickens no wall', () => {
    const bare = tray({ compartments: DEFAULT_BIN_PARAMS.compartments });
    expect(planPullTabs(bare, 30, 1.2)).toEqual([]);
    expect(pullTabBuildsAny(bare)).toBe(false);
    expect(pullTabBuildsAny(tray())).toBe(true);
    const plain = { ...bare, pullTab: undefined };
    expect(assembledHeight(bare).totalMm).toBe(assembledHeight(plain).totalMm);
    const frontTab = tray({ pullTab: resolvePullTab({ ...DEFAULT_PULL_TAB, enabled: true }) });
    expect(assembledHeight(tray()).totalMm).toBeGreaterThan(assembledHeight(plain).totalMm);
    expect(assembledHeight(tray()).totalMm).toBe(assembledHeight(frontTab).totalMm);
    expect(pullTabWallInset(tray())).toEqual({ front: 0, back: 0, left: 0, right: 0 });
    const both = tray({
      pullTab: resolvePullTab({ ...tray().pullTab, walls: ['front', 'center'] }),
    });
    expect(planPullTabs(both, 30, 1.2).map((plan) => plan.side)).toEqual(['front', 'center']);
    expect(pullTabWallInset(both).front).toBeGreaterThan(0);
  });
});
