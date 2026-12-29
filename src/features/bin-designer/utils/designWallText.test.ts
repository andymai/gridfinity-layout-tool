// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { designWallTextLayouts } from '@/features/bin-designer/utils/designWallText';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types';
import type { PullTabConfig, TextMode, WallTextFace } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { loadTestTypeMeasurer } from '@/test/testTypeMeasurer';

let measurer: TypeMeasurer;
beforeAll(() => {
  measurer = loadTestTypeMeasurer(['atkinson', 'allerta-stencil']);
});

function front(
  tab: Partial<PullTabConfig>,
  face: WallTextFace = 'outside',
  mode: TextMode = 'engrave'
) {
  const style = { font: 'atkinson', depth: 0.6, mode, anchor: 'center' } as const;
  const params = {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 4,
    textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, ...style },
    pullTab: { ...DEFAULT_PULL_TAB, enabled: true, ...tab },
    surfaceText: { walls: { front: 'Screws' }, wallFaces: { front: face } },
  };
  const [layout] = designWallTextLayouts(params, measurer);
  return { ...layout, fromBinCenter: layout.rectCenterU + cutoutInterior(params).offsetX };
}

describe('designWallTextLayouts with a pull tab', () => {
  const deep = { recessHeight: 26 };

  it('meets no recess that stays above the text, is on another wall, or has no depth', () => {
    expect(front({}, 'inside').meetsRecess).toBe(false);
    expect(front({ backRecess: true }).meetsRecess).toBe(false);
    expect(front({ ...deep, walls: ['back'] }, 'inside').meetsRecess).toBe(false);
    expect(front({ ...deep, enabled: false }, 'inside').meetsRecess).toBe(false);
    expect(front({ ...deep, recessDepth: 0 }, 'inside').meetsRecess).toBe(false);
  });

  it('gives outside text the same room when a tab thickens the next wall', () => {
    const beside = front({ walls: ['front', 'left', 'right'] });
    expect(beside.availW).toBeCloseTo(front({}).availW);
    expect(beside.plan.fontSize).toBeCloseTo(front({}).plan.fontSize);
  });

  it('meets a recess on its own face, and keeps the engraving depth of the style', () => {
    expect(front(deep, 'inside')).toMatchObject({ meetsRecess: true, recessMm: 1, depth: 0.6 });
    const emboss = front({ ...deep, backRecess: true }, 'outside', 'emboss');
    expect(emboss).toMatchObject({ meetsRecess: true, recessMm: 1, depth: 0.6 });
  });

  it('keeps 0.4 mm of wall before a recess on the other face, which only a through-cut meets', () => {
    expect(front(deep)).toMatchObject({ meetsRecess: false, depth: 0.6 });
    const thin = front({ ...deep, recessDepth: 2.2 });
    expect(thin.meetsRecess).toBe(false);
    expect(thin.depth).toBeCloseTo(0.4);
    expect(front(deep, 'outside', 'through-cut').meetsRecess).toBe(true);
  });

  it('centers outside text on the outer wall when a tab thickens the next wall', () => {
    const layout = front({ walls: ['front', 'left'] });
    expect(layout.fromBinCenter).toBeCloseTo(0);
    expect(layout.hostThickness).toBe(DEFAULT_PULL_TAB.thickness);
  });
});
