import type { BinParams } from '@/shared/types/bin';
import { isPartialMask } from './cellMask';
import { planHingeLid } from './hingeLidPlan';
import { shouldGenerateLid } from './lidCompatibility';
import {
  computeCutoutCenter,
  cornerSlackFor,
  cutoutOpens,
  resolveCutoutSpan,
  type CornerSlack,
  type CutoutCavity,
} from './wallCutoutPosition';

export interface OpenCutoutCorner {
  readonly frontBack: 'front' | 'back';
  readonly leftRight: 'left' | 'right';
}

const CORNERS: readonly OpenCutoutCorner[] = [
  { frontBack: 'front', leftRight: 'left' },
  { frontBack: 'front', leftRight: 'right' },
  { frontBack: 'back', leftRight: 'left' },
  { frontBack: 'back', leftRight: 'right' },
];

const SLACK_TOLERANCE_MM = 1e-6;

export function openCutoutCorners(
  params: BinParams,
  cavity: CutoutCavity
): readonly OpenCutoutCorner[] {
  const { walls, wallThickness } = params;
  if (!walls.enabled || walls.shape !== 'u-shape' || isPartialMask(params.cellMask)) return [];

  const reaches = (side: 'front' | 'back' | 'left' | 'right', end: keyof CornerSlack): boolean => {
    const cfg = walls[side];
    const span = side === 'front' || side === 'back' ? cavity.innerW : cavity.innerD;
    if (!cfg.enabled || !cutoutOpens(cfg, span, cavity.wallHeight - wallThickness)) return false;
    const width = resolveCutoutSpan(cfg, span);
    const center = computeCutoutCenter(span, width, wallThickness, cfg.alignment, cfg.offset);
    return cornerSlackFor(span, width, center)[end] <= wallThickness + SLACK_TOLERANCE_MM;
  };

  const open = CORNERS.filter(
    ({ frontBack, leftRight }) =>
      reaches(frontBack, leftRight) && reaches(leftRight, sideWallEnd(frontBack))
  );
  return open.length > 0 && cornersHoldLidMagnets(params) ? [] : open;
}

export function sideWallEnd(frontBack: OpenCutoutCorner['frontBack']): keyof CornerSlack {
  return frontBack === 'front' ? 'left' : 'right';
}

function cornersHoldLidMagnets(params: BinParams): boolean {
  return (
    (params.lid.attachment === 'magnetic' ||
      planHingeLid(params).geometry?.catchMode === 'magnets') &&
    shouldGenerateLid(params)
  );
}
