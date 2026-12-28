import { resolveEffectiveFont } from '@/shared/utils/typePlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import {
  applyTextCase,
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

export type CaptionSources = Pick<BinParams, 'textDefaults' | 'surfaceText' | 'label'> & {
  readonly compartments: Pick<BinParams['compartments'], 'compartmentTexts'>;
};

export function captionFaces(params: CaptionSources): CaptionFace[] {
  const { textDefaults, surfaceText } = params;
  const faces: (CaptionFace | null)[] = WALL_TEXT_SIDES.map((side) =>
    face(surfaceText?.walls?.[side], resolveWallTextStyle(textDefaults, surfaceText, side))
  );
  faces.push(face(surfaceText?.floorText, resolveFloorTextStyle(textDefaults, surfaceText)));
  faces.push(face(surfaceText?.lidText, resolveLidTextStyle(textDefaults, surfaceText)));
  if (params.label.enabled) {
    const tabStyle = resolveTextStyle(textDefaults, params.label.textStyle);
    for (const text of [
      ...(params.compartments.compartmentTexts ?? []),
      ...(params.label.rowTexts ?? []),
    ]) {
      faces.push(face(text, tabStyle));
    }
  }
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
