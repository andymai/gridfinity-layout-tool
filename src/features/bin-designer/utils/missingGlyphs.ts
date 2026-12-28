import { resolveEffectiveFont } from '@/shared/utils/typePlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { engravedCaptions } from '@/shared/utils/placedCaption';
import { isPartialMask } from '@/shared/utils/cellMask';
import { labelPlateTextMode } from '@/shared/constants/labelPlates';
import {
  applyTextCase,
  isSlideLid,
  resolveFloorTextStyle,
  resolveLidTextStyle,
  resolveTextStyle,
  resolveWallTextStyle,
  WALL_TEXT_SIDES,
} from '@/features/bin-designer/types';
import type { BinParams, TextFontFamily, TextStyleDefaults } from '@/features/bin-designer/types';

export interface CaptionFace {
  readonly text: string;
  readonly font: TextFontFamily;
}

export interface MissingGlyphs {
  readonly font: TextFontFamily;
  readonly chars: readonly string[];
}

function face(text: string | undefined, style: TextStyleDefaults): CaptionFace | null {
  if (text === undefined || text.trim() === '') return null;
  return {
    text: applyTextCase(text, style.textCase),
    font: resolveEffectiveFont(style.font, style.mode),
  };
}

function lidPrintsText(params: BinParams): boolean {
  const { lid } = params;
  const stackGridOwnsTop = lid.stackableTop && !lid.stackLipOnly && !isSlideLid(lid);
  return lid.enabled && !stackGridOwnsTop && !isPartialMask(params.cellMask);
}

function tabStyle(params: BinParams): TextStyleDefaults {
  const { textDefaults, label } = params;
  if ((label.mode ?? 'text') !== 'socket') return resolveTextStyle(textDefaults, label.textStyle);
  const mode = labelPlateTextMode(textDefaults.mode);
  return { ...textDefaults, mode: mode === 'deboss' ? 'engrave' : mode };
}

export function captionFaces(params: BinParams, nozzleSizeMm?: number): CaptionFace[] {
  const { textDefaults, surfaceText } = params;
  const faces: (CaptionFace | null)[] = WALL_TEXT_SIDES.map((side) =>
    face(surfaceText?.walls?.[side], resolveWallTextStyle(textDefaults, surfaceText, side))
  );
  faces.push(face(surfaceText?.floorText, resolveFloorTextStyle(textDefaults, surfaceText)));
  if (lidPrintsText(params)) {
    faces.push(face(surfaceText?.lidText, resolveLidTextStyle(textDefaults, surfaceText)));
  }
  const tab = tabStyle(params);
  for (const text of engravedCaptions(params, nozzleSizeMm)) faces.push(face(text, tab));
  return faces.filter((f): f is CaptionFace => f !== null);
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
