import { WALL_TEXT_SIDES, resolveWallTextStyle } from '@/features/bin-designer/types';
import type { BinParams, TextFontFamily, WallTextSide } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import { planPullTabs } from '@/shared/utils/pullTabPlan';
import type { PullTabPlan } from '@/shared/utils/pullTabPlan';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import { resolveEffectiveFont } from '@/shared/utils/typePlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { computeWallTextLayouts, WALL_TEXT_ENGRAVE_FLOOR } from '@/shared/utils/wallTextPlan';
import type { WallTextLayout } from '@/shared/utils/wallTextPlan';

export function wallTextFonts(params: BinParams): TextFontFamily[] {
  const fonts = new Set<TextFontFamily>();
  for (const side of WALL_TEXT_SIDES) {
    if ((params.surfaceText?.walls?.[side]?.trim() ?? '') === '') continue;
    const style = resolveWallTextStyle(params.textDefaults, params.surfaceText, side);
    fonts.add(resolveEffectiveFont(style.font, style.mode));
  }
  return [...fonts];
}

export function designWallTextLayouts(params: BinParams, measurer: TypeMeasurer): WallTextLayout[] {
  const heights = labelTabInteriorDims(params);
  if (!heights) return [];
  const { innerW, innerD } = cutoutInterior(params);
  return computeWallTextLayouts(
    params,
    {
      innerW,
      innerD,
      wallHeight: heights.wallHeight,
      interiorHeight: heights.interiorHeight,
      solid: params.base.solid,
      isSlotted: params.style === 'slotted',
    },
    measurer
  );
}

function recessReachesText(text: WallTextLayout, tab: PullTabPlan): boolean {
  if (tab.recessDepth <= 0) return false;
  if (text.face === 'inside' || tab.backRecess) return true;
  if (text.mode === 'through-cut') return true;
  const between = tab.thickness - tab.recessDepth - text.depth;
  return text.mode === 'engrave' && between < WALL_TEXT_ENGRAVE_FLOOR;
}

export function pullTabTextOverlaps(params: BinParams, measurer: TypeMeasurer): WallTextSide[] {
  const heights = labelTabInteriorDims(params);
  if (!heights) return [];
  const rimZ = heights.wallHeight + heights.collarHeight;
  const tabs = planPullTabs(params, rimZ, resolveBinFloorMm(params));
  if (tabs.length === 0) return [];
  const { offsetX, offsetY } = cutoutInterior(params);
  return designWallTextLayouts(params, measurer)
    .filter((text) => {
      const tab = tabs.find((plan) => plan.side === text.side);
      if (!tab || !recessReachesText(text, tab)) return false;
      const along = text.centerU + (tab.axis === 'width' ? offsetX : offsetY);
      const recessZ = tab.recessTop - tab.recessHeight / 2;
      return (
        Math.abs(along) < (text.textW + tab.recessWidth) / 2 &&
        Math.abs(text.centerZ - recessZ) < (text.textH + tab.recessHeight) / 2
      );
    })
    .map((text) => text.side);
}
