// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import {
  designWallTextLayouts,
  pullTabTextOverlaps,
  wallTextFonts,
} from '@/features/bin-designer/utils/designWallText';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types';
import type {
  BinParams,
  PullTabConfig,
  TextMode,
  WallTextFace,
} from '@/features/bin-designer/types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { loadTestTypeMeasurer } from '@/test/testTypeMeasurer';

let measurer: TypeMeasurer;
beforeAll(() => {
  measurer = loadTestTypeMeasurer(['atkinson', 'allerta-stencil']);
});

const design = (
  tab: Partial<PullTabConfig>,
  face: WallTextFace = 'outside',
  mode: TextMode = 'engrave'
): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  height: 4,
  textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, font: 'atkinson', mode, anchor: 'center' },
  pullTab: { ...DEFAULT_PULL_TAB, enabled: true, ...tab },
  surfaceText: { walls: { front: 'Screws' }, wallFaces: { front: face } },
});
const overlaps = (...args: Parameters<typeof design>) =>
  pullTabTextOverlaps(design(...args), measurer);

describe('pullTabTextOverlaps', () => {
  const deep = { recessHeight: 26 };

  it('finds nothing while the recess stays above the text, or is on another wall', () => {
    expect(overlaps({}, 'inside')).toEqual([]);
    expect(overlaps({ backRecess: true })).toEqual([]);
    expect(overlaps({ ...deep, walls: ['back'] }, 'inside')).toEqual([]);
    expect(overlaps({ ...deep, enabled: false }, 'inside')).toEqual([]);
  });

  it('finds text on the face that the recess cuts', () => {
    expect(overlaps(deep, 'inside')).toEqual(['front']);
    expect(overlaps({ ...deep, backRecess: true }, 'outside', 'emboss')).toEqual(['front']);
    expect(overlaps({ ...deep, recessDepth: 0 }, 'inside')).toEqual([]);
  });

  it('finds text on the other face only when too little wall stays between them', () => {
    expect(overlaps(deep)).toEqual([]);
    expect(overlaps({ ...deep, recessDepth: 2.2 })).toEqual(['front']);
    expect(overlaps(deep, 'outside', 'through-cut')).toEqual(['front']);
    expect(overlaps({ ...deep, recessDepth: 2.2 }, 'outside', 'emboss')).toEqual([]);
  });
});

describe('designWallTextLayouts', () => {
  it('centers outside text on the outer wall when a tab thickens the next wall', () => {
    const params = design({ walls: ['front', 'left'], wall: 'width' });
    const [layout] = designWallTextLayouts(params, measurer);
    expect(layout.rectCenterU + cutoutInterior(params).offsetX).toBeCloseTo(0);
    expect(layout.hostThickness).toBe(DEFAULT_PULL_TAB.thickness);
  });
});

describe('wallTextFonts', () => {
  it('names the face that each written wall prints in', () => {
    expect(wallTextFonts(design({}))).toEqual(['atkinson']);
    expect(wallTextFonts(design({}, 'outside', 'through-cut'))).toEqual(['allerta-stencil']);
    expect(wallTextFonts(DEFAULT_BIN_PARAMS)).toEqual([]);
  });
});
