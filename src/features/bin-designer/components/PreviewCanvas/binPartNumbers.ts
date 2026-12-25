import { WALL_THICKNESS_OPTIONS } from '@/features/bin-designer/constants';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { BinParams } from '@/features/bin-designer/types';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import {
  compartmentNumbers,
  resizeCompartment,
} from '@/features/bin-designer/utils/compartmentNumbers';
import { SHIFT_UI_STEP_MM } from '@/features/bin-designer/utils/dividerAngle';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { lockedNote, refusalText } from '@/features/bin-designer/utils/sizeNotes';
import type { TFunction } from '@/i18n';
import { isErr } from '@/core/result';
import type { PartNumber } from '@/shared/components/preview/parts/PartNumbers';
import { hasSolidBody } from '@/shared/utils/cutoutLabelSocketPlan';

const [THINNEST] = WALL_THICKNESS_OPTIONS;
const THICKEST = Math.max(...WALL_THICKNESS_OPTIONS);
const ROUNDING = 1e-6;

/** Of two that are as near, the thicker one. */
const nearestThickness = (mm: number): number =>
  WALL_THICKNESS_OPTIONS.reduce<number>(
    (best, option) => (Math.abs(option - mm) <= Math.abs(best - mm) + ROUNDING ? option : best),
    THINNEST
  );

const nextThickness = (mm: number, by: number): number =>
  by > 0
    ? (WALL_THICKNESS_OPTIONS.find((option) => option > mm + ROUNDING) ?? THICKEST)
    : (WALL_THICKNESS_OPTIONS.findLast((option) => option < mm - ROUNDING) ?? THINNEST);

/** The sizes of a part that its toolbar has a field for. */
export function binPartNumbers(
  part: BinPart,
  params: BinParams,
  getStore: () => DesignerState,
  t: TFunction
): readonly PartNumber[] {
  if (part.kind === 'wall' || part.kind === 'body') {
    // Without a hollow inside, its walls have no thickness.
    if (hasSolidBody(params)) return [];
    const mm = params.wallThickness;
    return [
      {
        label: t('binDesigner.part.allWalls'),
        mm,
        minMm: THINNEST,
        maxMm: THICKEST,
        stepMm: 0.2,
        stepped: (by) => nextThickness(mm, by),
        set: (typed) => {
          const next = nearestThickness(typed);
          const { params: now, setParam } = getStore();
          if (next === now.wallThickness) return null;
          trackBinTool('part_number');
          setParam('wallThickness', next);
          return null;
        },
      },
    ];
  }
  if (part.kind !== 'compartment') return [];
  return compartmentNumbers(params, part.id).map(({ axis, mm, size }): PartNumber => {
    const label = t(
      axis === 'width' ? 'binDesigner.bento.widthField' : 'binDesigner.bento.depthField'
    );
    if ('lock' in size) return { label, mm, lockedBecause: lockedNote(size.lock, axis, t) };
    return {
      ...{ label, mm, ...size },
      stepMm: SHIFT_UI_STEP_MM,
      set: (typed) => {
        trackBinTool('part_number');
        const result = resizeCompartment(getStore(), part.id, axis, typed);
        return isErr(result) ? refusalText(result.error, null, t) : null;
      },
    };
  });
}
