/** Material removed by wall, divider and floor patterns, for print estimates. */

import { baseWallHeight, socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams, WallPatternType } from '@/features/bin-designer/types';
import {
  isSocketlessBase,
  isUndersideRelief,
  MAX_PLATE_THICKNESS_MM,
  plateThicknessMm,
} from '@/features/bin-designer/types/base';
import {
  DEFAULT_PATTERN_SCALE,
  DEFAULT_PATTERN_WEB_THICKNESS,
  isKumikoPattern,
} from '@/features/bin-designer/types';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { dividerRuns, runSlope } from '@/shared/utils/dividerRuns';
import { computeInteriorHeight } from '@/shared/utils/scoopCalculations';
import { getSlotFreeWalls } from '@/shared/utils/slotFreeWalls';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { LowFrontSide } from '@/shared/types/bin';
import { resolveLowFront, type LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import { lowFrontBandShare } from './printLowFrontVolume';
import { raisedShapesBuild } from '@/shared/utils/raisedShapes';
import { resolveWallPatternSides } from '@/shared/utils/wallPatternSides';
import { interiorFilletCornerMm, interiorFilletRiseMm } from '@/shared/utils/interiorFillet';
import {
  BOTTOM_SOLID_SKIRT,
  CUTOUT_BORDER_WIDTH,
  TOP_KEEP_OUT,
} from '@/shared/constants/wallBands';
import { FLOOR_PATTERN_BORDER, floorWindowSpan } from '@/shared/generation/floorPatternMetrics';
import type { CellInfo } from '@/shared/generation/cellDecomposition';
import {
  stampPatternOpenArea,
  stampPatternOpening,
  wallPatternElementMetrics,
} from '@/shared/generation/wallPatternMetrics';
import type { StampPatternOpening } from '@/shared/generation/wallPatternMetrics';

/**
 * Approximate open-area fraction of each pattern at neutral scale — the share
 * of the face removed by the perforation. Outer walls price stamped patterns
 * exactly (see `stampedWallOpenArea`); this table covers the kumiko lattices
 * and divider faces. Honeycomb's 0.907 runs about 1.4x the real stamp area.
 *
 * Mirrors the geometry in patterns/* (cross-feature import not allowed). These
 * are estimates; the true fraction shifts slightly with web and keep-outs.
 */
const PATTERN_VOID_FRACTION: Record<WallPatternType, number> = {
  honeycomb: 0.907,
  round: 0.62,
  diamond: 0.72,
  triangle: 0.42,
  slots: 0.48,
  mitsukude: 0.58,
  goma: 0.45,
  asanoha: 0.3,
  sakura: 0.4,
  rindo: 0.45,
  mikado: 0.42,
  'tsumiishi-kikko': 0.45,
};

const WALLS = ['front', 'back', 'left', 'right'] as const;

interface PatternedSpan {
  readonly length: number;
  /** What a low front leaves of the wall's pattern band. */
  readonly share: number;
}

export interface WallPatternReduction {
  readonly wallsMm3: number;
  readonly dividersMm3: number;
}

/**
 * Volume removed by wall-pattern cutouts, for any pattern type.
 *
 * Stamped patterns count their real holes; kumiko lattices take an
 * open-area fraction of the face, modulated by the scale slider. Either way
 * the cut goes through the full wall thickness.
 */
export function computeWallPatternReduction(
  params: BinParams,
  outerW: number,
  outerD: number,
  totalH: number,
  wallThickness: number,
  bottomH: number
): WallPatternReduction {
  const innerW = outerW - 2 * wallThickness;
  const innerD = outerD - 2 * wallThickness;

  // wallThickness clears the floor slab; the skirt is the solid band above it
  // that anchors the lowest element row. Mirrors wallPatterns.ts.
  const bottomKeepOut =
    plateThicknessMm(wallThickness) + BOTTOM_SOLID_SKIRT + interiorFilletRiseMm(params);
  const sides = resolveWallPatternSides(params.wallPattern);
  const free = getSlotFreeWalls(params);
  const lowFront = resolveLowFront(params);
  const bandShare = (side: LowFrontSide): number =>
    lowFront ? lowFrontBandShare(lowFront, side, bottomKeepOut, stampBandTop(params, totalH)) : 1;
  const spans = WALLS.filter((side) => free[side] && sides[side]).map((side) => ({
    length: side === 'front' || side === 'back' ? innerW : innerD,
    share: bandShare(side),
  }));

  // Must match wallPatterns.ts constants (cross-feature import not allowed)
  const HEX_RADIUS = 1.8;
  const WEB_THICKNESS = 0.8;

  const wallHeight = totalH - bottomH;
  const patternHeight = wallHeight - TOP_KEEP_OUT - bottomKeepOut;
  const minPatternH = Math.sqrt(3) * HEX_RADIUS + WEB_THICKNESS;
  const fractionFits = patternHeight >= minPatternH;

  // Pattern open-area fraction, modulated by scale (0.5 = neutral, factor 1.0)
  // and by the strut width, which the table's fractions assume at 0.8mm.
  const scale = params.wallPattern.scale ?? DEFAULT_PATTERN_SCALE;
  const base = PATTERN_VOID_FRACTION[params.wallPattern.pattern];
  const coverageFraction = fractionFits
    ? Math.min(
        0.95,
        Math.max(0, base * (0.85 + 0.3 * scale) * strutWidthFactor(params, patternHeight))
      )
    : 0;

  const wallOpenArea = isKumikoPattern(params.wallPattern.pattern)
    ? wallThickness > MAX_PLATE_THICKNESS_MM
      ? 0
      : spans.reduce((sum, { length, share }) => sum + length * share, 0) *
        patternHeight *
        coverageFraction
    : stampedWallOpenArea(params, spans, totalH, wallThickness);
  const dividersMm3 = fractionFits
    ? dividerPatternReduction(params, innerW, innerD, coverageFraction, lowFront)
    : 0;

  // Prisms cut straight through the wall, so each mm² open removes one wall thickness.
  return { wallsMm3: wallOpenArea * wallThickness, dividersMm3 };
}

/**
 * Exact open area (mm²) of a stamped pattern across the given wall spans:
 * the worker's own stamp calculator, over the band and corner keep-outs
 * `wallPatterns.ts` stamps into. Whole rows drop out as the band shrinks, so
 * a fraction of face area misses steps of a third of the removal.
 */
function stampedWallOpenArea(
  params: BinParams,
  spans: readonly PatternedSpan[],
  totalH: number,
  wallThickness: number
): number {
  const hasLip = params.base.stackingLip;
  const bottomKeepOut =
    plateThicknessMm(wallThickness) + BOTTOM_SOLID_SKIRT + interiorFilletRiseMm(params);
  const bandHeight = stampBandTop(params, totalH) - bottomKeepOut;

  const { pattern, webThickness } = params.wallPattern;
  const scale = params.wallPattern.scale ?? DEFAULT_PATTERN_SCALE;
  const { minPatternHeight } = wallPatternElementMetrics(
    pattern,
    params.height,
    scale,
    webThickness
  );
  if (bandHeight < minPatternHeight) return 0;

  const cornerKeepOut = Math.max(
    GRIDFINITY.BOX_CORNER_RADIUS - wallThickness,
    interiorFilletCornerMm(params),
    hasLip ? 0 : CUTOUT_BORDER_WIDTH
  );
  return spans.reduce(
    (sum, { length, share }) =>
      sum +
      share *
        stampPatternOpenArea(
          pattern,
          params.height,
          scale,
          Math.max(0, length - 2 * cornerKeepOut),
          bandHeight,
          webThickness
        ),
    0
  );
}

/** Top of the band that the worker stamps on an outer wall, from the bottom of the box. */
function stampBandTop(params: BinParams, totalH: number): number {
  const interiorHeight = computeInteriorHeight(
    baseWallHeight(params.base, totalH),
    params.base.stackingLip,
    GRIDFINITY.LIP_SMALL_TAPER
  );
  return interiorHeight - TOP_KEEP_OUT;
}

/**
 * How much of the default-web open area survives at this design's strut width.
 *
 * Read off the exact stamp model over a metre of band, where the edge margin
 * is noise, so the factor follows the real element spacing. 1 for a kumiko
 * lattice, which has no stamped web, and whenever the design keeps the
 * default; 0 when the wider strut lifts the pattern's minimum band height
 * past this wall, which is the case the worker leaves solid.
 */
function strutWidthFactor(params: BinParams, patternHeight: number): number {
  const { pattern, webThickness } = params.wallPattern;
  if (webThickness === undefined || webThickness === DEFAULT_PATTERN_WEB_THICKNESS) return 1;
  const scale = params.wallPattern.scale ?? DEFAULT_PATTERN_SCALE;
  const { minPatternHeight } = wallPatternElementMetrics(
    pattern,
    params.height,
    scale,
    webThickness
  );
  if (patternHeight < minPatternHeight) return 0;
  const reference = stampPatternOpenArea(pattern, params.height, scale, 1000, patternHeight);
  if (reference <= 0) return 1;
  const actual = stampPatternOpenArea(
    pattern,
    params.height,
    scale,
    1000,
    patternHeight,
    webThickness
  );
  return actual / reference;
}

/**
 * Extra material removed when the pattern is carried through the compartment
 * dividers.
 *
 * Same open-area model as the outer walls, applied to the divider face area
 * and cut through the divider's own thickness. The band is re-fitted to the
 * divider height, matching `planDividerPatterns` — a shortened divider offers
 * proportionally less to perforate.
 */
function dividerPatternReduction(
  params: BinParams,
  innerW: number,
  innerD: number,
  coverageFraction: number,
  lowFront: LowFrontPlan | null
): number {
  // Mirrors the worker's `dividerPatternsApply` gate — subtracting for a bin
  // the generator never patterns would make the estimate disagree with the
  // geometry it is describing.
  if (params.wallPattern.dividers !== true) return 0;
  if (params.style !== 'standard') return 0;
  if (params.base.solid) return 0;
  if (isPartialMask(params.cellMask)) return 0;
  if (params.compartments.thickness <= 0) return 0;

  const dividerHeight = effectiveDividerHeight(params);

  const bandBottom =
    plateThicknessMm(params.wallThickness) + BOTTOM_SOLID_SKIRT + interiorFilletRiseMm(params);
  const bandTop = dividerHeight - TOP_KEEP_OUT;
  const bandHeight = bandTop - bandBottom;
  if (bandHeight <= 0) return 0;

  const length = patternedDividerLength(params, innerW, innerD);
  if (length <= 0) return 0;

  // A lane divider loses what the wall beside the low one loses. Rows spread over
  // the depth lose that much on average.
  const share = lowFront
    ? lowFrontBandShare(lowFront, wallBeside(lowFront.side), bandBottom, bandTop)
    : 1;
  return length * bandHeight * share * coverageFraction * params.compartments.thickness;
}

const wallBeside = (side: LowFrontSide): LowFrontSide =>
  side === 'front' || side === 'back' ? 'left' : 'front';

export interface FloorPatternOpening extends StampPatternOpening {
  readonly depthMm: number;
}

const NO_OPENING: FloorPatternOpening = { areaMm2: 0, edgeMm: 0, depthMm: 0 };

/**
 * What the floor pattern removes: the open area of every window, and what its
 * holes run through. Under a flat base, an underside relief and detachable
 * feet that is the floor alone; an integral foot adds its whole depth.
 *
 * Open area is measured from the real element placement rather than a
 * fraction-of-area model: a per-foot window is only ~33mm across, and over a box
 * that small the margin the calculator leaves at every edge is most of the box.
 *
 * Mirrors the worker's `floorPatternApplies` gate so the estimate can't claim a
 * saving the generator never makes.
 */
export function floorPatternOpening(
  params: BinParams,
  innerW: number,
  innerD: number,
  floorThickness: number,
  feet: readonly CellInfo[],
  feetDetach: boolean
): FloorPatternOpening {
  const floorPattern = params.floorPattern;
  if (floorPattern?.enabled !== true) return NO_OPENING;
  if (raisedShapesBuild(params)) return NO_OPENING;
  // `style === 'solid'` alongside `base.solid`: the two are kept in lockstep by
  // a runtime IMPLICATION_RULE, not by `migrateParams`, so a crafted design can
  // carry one without the other.
  if (params.base.solid || params.style === 'solid') return NO_OPENING;
  // Mirrors `floorPatternApplies`: an interior lite floor has no slab left to
  // perforate, but the underside relief keeps one and still cuts the holes.
  if (params.base.lightweight && !isUndersideRelief(params.base)) return NO_OPENING;
  if (params.base.spacer) return NO_OPENING;
  // The generator forces a base-only bin down the solid path, so no floor
  // pattern is ever cut. `base.solid` above does not catch it: IMPLICATION_RULES
  // hold that flag false while the tray keeps style 'standard'.
  if (params.base.tile === true) return NO_OPENING;
  if (params.width <= 0 || params.depth <= 0) return NO_OPENING;

  const isFlat = isSocketlessBase(params.base.style);
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  const scale = floorPattern.scale ?? DEFAULT_PATTERN_SCALE;
  const opening = (w: number, h: number): StampPatternOpening =>
    stampPatternOpening(floorPattern.pattern, params.height, scale, w, h);

  if (isFlat) {
    const border = 2 * FLOOR_PATTERN_BORDER;
    return { ...opening(innerW - border, innerD - border), depthMm: floorThickness };
  }
  const footWindow = (units: number, pitch: number): number =>
    floorWindowSpan(units, pitch, params.wallThickness);
  const openPerSize = new Map<string, StampPatternOpening>();
  let areaMm2 = 0;
  let edgeMm = 0;
  for (const { widthUnits, depthUnits } of feet) {
    const key = `${widthUnits}x${depthUnits}`;
    const open =
      openPerSize.get(key) ??
      opening(footWindow(widthUnits, params.gridUnitMm), footWindow(depthUnits, gridUnitMmY));
    openPerSize.set(key, open);
    areaMm2 += open.areaMm2;
    edgeMm += open.edgeMm;
  }
  const slabOnly = isUndersideRelief(params.base) || feetDetach;
  const socketMm = slabOnly ? 0 : socketHeightMm(params.base.lowProfile);
  return { areaMm2, edgeMm, depthMm: floorThickness + socketMm };
}

/**
 * Height an interior divider actually reaches, in mm.
 *
 * Mirrors the generator: dividers rise from the cavity floor to the interior
 * ceiling (the stacking lip's bottom taper eats into it), capped by the
 * user's `dividerHeight`. Shared by the volume and the pattern-reduction terms
 * so shortening the dividers moves both together.
 */
export function effectiveDividerHeight(params: BinParams): number {
  const totalH = params.height * params.heightUnitMm;
  const wallHeight = baseWallHeight(params.base, totalH);
  const interiorHeight = computeInteriorHeight(
    wallHeight,
    params.base.stackingLip,
    GRIDFINITY.LIP_SMALL_TAPER
  );
  return resolveCompartmentDividerHeight(
    params.compartments.dividerHeight,
    interiorHeight,
    dividersRiseIntoLip(params)
  );
}

/** The length of the dividers that the worker cuts a pattern into: it leaves a leaning one whole. */
export function patternedDividerLength(params: BinParams, innerW: number, innerD: number): number {
  return dividerRuns(params.compartments, innerW, innerD)
    .filter(({ rakeDeg }) => rakeDeg === 0)
    .reduce((sum, run) => sum + (run.to - run.from) * Math.hypot(1, runSlope(run)), 0);
}
