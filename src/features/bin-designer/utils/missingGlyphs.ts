import { resolveEffectiveFont } from '@/shared/utils/typePlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { engravedCaptions } from '@/shared/utils/placedCaption';
import { isPartialMask } from '@/shared/utils/cellMask';
import { labelPlateTextMode } from '@/shared/constants/labelPlates';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { labelledInstances } from '@/shared/utils/cutoutArray';
import { isCutoutEngraveMode, isCutoutSocketMode } from '@/shared/utils/cutoutLabelSocketPlan';
import { lidTextHosts } from '@/features/bin-designer/types/featureColors';
import {
  applyTextCase,
  isSlideLid,
  resolveFloorTextStyle,
  resolveLidTextStyle,
  resolveTextStyle,
  resolveWallTextStyle,
  WALL_TEXT_SIDES,
} from '@/features/bin-designer/types';
import type {
  BinParams,
  Cutout,
  TextFontFamily,
  TextStyleDefaults,
} from '@/features/bin-designer/types';

export interface CaptionFace {
  readonly text: string;
  readonly font: TextFontFamily;
}

export interface MissingGlyphs {
  readonly font: TextFontFamily;
  readonly chars: readonly string[];
}

function lidPrintsText(params: BinParams): boolean {
  const { lid } = params;
  const stackGridOwnsTop = lid.stackableTop && !lid.stackLipOnly && !isSlideLid(lid);
  return lid.enabled && !stackGridOwnsTop && !isPartialMask(params.cellMask);
}

function plateStyle(textDefaults: TextStyleDefaults): TextStyleDefaults {
  const mode = labelPlateTextMode(textDefaults.mode);
  return { ...textDefaults, mode: mode === 'deboss' ? 'engrave' : mode };
}

function cutoutStyle(textDefaults: TextStyleDefaults, cutout: Cutout): TextStyleDefaults | null {
  if (cutout.hidden === true) return null;
  if (isCutoutSocketMode(cutout)) return plateStyle(textDefaults);
  if (!isCutoutEngraveMode(cutout)) return null;
  const style = resolveTextStyle(textDefaults, cutout.textStyle);
  return style.mode === 'through-cut' ? { ...style, mode: 'engrave' } : style;
}

export function captionFaces(params: BinParams, nozzleSizeMm?: number): CaptionFace[] {
  const { textDefaults, surfaceText, label, lid } = params;
  const faces: CaptionFace[] = [];
  const add = (text: string | undefined, style: TextStyleDefaults): void => {
    if (text === undefined || text.trim() === '') return;
    faces.push({
      text: applyTextCase(text, style.textCase),
      font: resolveEffectiveFont(style.font, style.mode),
    });
  };
  const addCutouts = (cutouts: readonly Cutout[]): void => {
    for (const cutout of cutouts) {
      const style = cutoutStyle(textDefaults, cutout);
      if (style) for (const instance of labelledInstances(cutout)) add(instance.label, style);
    }
  };

  for (const side of WALL_TEXT_SIDES) {
    add(surfaceText?.walls?.[side], resolveWallTextStyle(textDefaults, surfaceText, side));
  }
  add(surfaceText?.floorText, resolveFloorTextStyle(textDefaults, surfaceText));
  if (lidPrintsText(params)) {
    add(surfaceText?.lidText, resolveLidTextStyle(textDefaults, surfaceText));
  }
  const tab =
    (label.mode ?? 'text') === 'socket'
      ? plateStyle(textDefaults)
      : resolveTextStyle(textDefaults, label.textStyle);
  for (const text of engravedCaptions(params, nozzleSizeMm)) add(text, tab);
  for (const { text } of planLowFrontLabel({ ...params, nozzleSizeMm }).plates)
    add(text, plateStyle(textDefaults));
  addCutouts(params.cutouts);
  if (lid.enabled) {
    const { elements } = lidTextHosts(params);
    addCutouts((lid.cutouts ?? []).filter((c) => elements.includes(c)));
  }
  return faces;
}

export function findMissingGlyphs(
  faces: readonly CaptionFace[],
  measurer: TypeMeasurer
): MissingGlyphs[] {
  const byFont = new Map<TextFontFamily, Set<string>>();
  for (const { text, font } of faces) {
    for (const char of Array.from(text)) {
      if (char.trim() === '' || measurer.covers(char, font)) continue;
      const chars = byFont.get(font) ?? new Set<string>();
      chars.add(char);
      byFont.set(font, chars);
    }
  }
  return [...byFont].map(([font, chars]) => ({ font, chars: [...chars] }));
}
