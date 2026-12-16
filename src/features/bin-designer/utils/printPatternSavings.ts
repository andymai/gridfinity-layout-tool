/** Material removed by wall, divider and floor patterns, for print estimates. */

import { baseWallHeight, socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams, WallPatternType } from '@/features/bin-designer/types';
import { isSocketlessBase, isUndersideRelief } from '@/features/bin-designer/types/base';
import {
  DEFAULT_PATTERN_SCALE,
  DEFAULT_PATTERN_WEB_THICKNESS,
  isKumikoPattern,
} from '@/features/bin-designer/types';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { buildOverrideLookup, findPairAwareRuns, overrideKey } from './compartments';
import { computeInteriorHeight } from '@/shared/utils/scoopCalculations';
import { getSlotFreeWalls } from '@/shared/utils/slotFreeWalls';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { isPartialMask } from '@/shared/utils/cellMask';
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
  wallPatternElementMetrics,
} from '@/shared/generation/wallPatternMetrics';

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
): number {
  const innerW = outerW - 2 * wallThickness;
  const innerD = outerD - 2 * wallThickness;

  const sides = resolveWallPatternSides(params.wallPattern);
  const free = getSlotFreeWalls(params);
  const spans = [
    free.front && sides.front ? innerW : 0,
    free.back && sides.back ? innerW : 0,
    free.left && sides.left ? innerD : 0,
    free.right && sides.right ? innerD : 0,
  ];

  // Must match wallPatterns.ts constants (cross-feature import not allowed)
  const HEX_RADIUS = 1.8;
  const WEB_THICKNESS = 0.8;

  const wallHeight = totalH - bottomH;
  // wallThickness clears the floor slab; the skirt is the solid band above it
  // that anchors the lowest element row. Mirrors wallPatterns.ts.
  const bottomKeepOut = wallThickness + BOTTOM_SOLID_SKIRT + interiorFilletRiseMm(params);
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
    ? spans.reduce((sum, span) => sum + span, 0) * patternHeight * coverageFraction
    : stampedWallOpenArea(params, spans, totalH, wallThickness);
  const dividerRemoval = fractionFits
    ? dividerPatternReduction(params, innerW, innerD, coverageFraction)
    : 0;

  // Prisms cut straight through the wall, so each mm² open removes one wall thickness.
  return wallOpenArea * wallThickness + dividerRemoval;
}

/**
 * Exact open area (mm²) of a stamped pattern across the given wall spans:
 * the worker's own stamp calculator, over the band and corner keep-outs
 * `wallPatterns.ts` stamps into. Whole rows drop out as the band shrinks, so
 * a fraction of face area misses steps of a third of the removal.
 */
function stampedWallOpenArea(
  params: BinParams,
  spans: readonly number[],
  totalH: number,
  wallThickness: number
): number {
  const hasLip = params.base.stackingLip;
  const bandTop = computeInteriorHeight(
    baseWallHeight(params.base, totalH),
    hasLip,
    GRIDFINITY.LIP_SMALL_TAPER
  );
  const bottomKeepOut = wallThickness + BOTTOM_SOLID_SKIRT + interiorFilletRiseMm(params);
  const bandHeight = bandTop - TOP_KEEP_OUT - bottomKeepOut;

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
    (sum, span) =>
      span > 0
        ? sum +
          stampPatternOpenArea(
            pattern,
            params.height,
            scale,
            Math.max(0, span - 2 * cornerKeepOut),
            bandHeight,
            webThickness
          )
        : sum,
    0
  );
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
  coverageFraction: number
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

  const bandHeight =
    dividerHeight -
    TOP_KEEP_OUT -
    (params.wallThickness + BOTTOM_SOLID_SKIRT + interiorFilletRiseMm(params));
  if (bandHeight <= 0) return 0;

  const length = patternedDividerLength(params, innerW, innerD);
  if (length <= 0) return 0;

  return length * bandHeight * coverageFraction * params.compartments.thickness;
}

/**
 * Volume removed by the floor pattern: the open area of every window times what
 * its holes run through. Under a flat base, an underside relief and detachable
 * feet that is the floor alone; an integral foot adds its whole depth.
 *
 * Open area is measured from the real element placement rather than a
 * fraction-of-area model: a per-foot window is only ~33mm across, and over a box
 * that small the margin the calculator leaves at every edge is most of the box.
 *
 * Mirrors the worker's `floorPatternApplies` gate so the estimate can't claim a
 * saving the generator never makes.
 */
export function computeFloorPatternReduction(
  params: BinParams,
  innerW: number,
  innerD: number,
  floorThickness: number,
  feet: readonly CellInfo[],
  feetDetach: boolean
): number {
  const floorPattern = params.floorPattern;
  if (floorPattern?.enabled !== true) return 0;
  // `style === 'solid'` alongside `base.solid`: the two are kept in lockstep by
  // a runtime IMPLICATION_RULE, not by `migrateParams`, so a crafted design can
  // carry one without the other.
  if (params.base.solid || params.style === 'solid') return 0;
  // Mirrors `floorPatternApplies`: an interior lite floor has no slab left to
  // perforate, but the underside relief keeps one and still cuts the holes.
  if (params.base.lightweight && !isUndersideRelief(params.base)) return 0;
  if (params.base.spacer) return 0;
  // The generator forces a base-only bin down the solid path, so no floor
  // pattern is ever cut. `base.solid` above does not catch it: IMPLICATION_RULES
  // hold that flag false while the tray keeps style 'standard'.
  if (params.base.tile === true) return 0;
  if (params.width <= 0 || params.depth <= 0) return 0;

  const isFlat = isSocketlessBase(params.base.style);
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  const scale = floorPattern.scale ?? DEFAULT_PATTERN_SCALE;
  const openArea = (w: number, h: number): number =>
    stampPatternOpenArea(floorPattern.pattern, params.height, scale, w, h);

  if (isFlat) {
    const border = 2 * FLOOR_PATTERN_BORDER;
    return openArea(innerW - border, innerD - border) * floorThickness;
  }
  const footWindow = (units: number, pitch: number): number =>
    floorWindowSpan(units, pitch, params.wallThickness);
  const openPerSize = new Map<string, number>();
  const open = feet.reduce((sum, { widthUnits, depthUnits }) => {
    const key = `${widthUnits}x${depthUnits}`;
    const area =
      openPerSize.get(key) ??
      openArea(footWindow(widthUnits, params.gridUnitMm), footWindow(depthUnits, gridUnitMmY));
    openPerSize.set(key, area);
    return sum + area;
  }, 0);
  const slabOnly = isUndersideRelief(params.base) || feetDetach;
  return open * (floorThickness + (slabOnly ? 0 : socketHeightMm(params.base.lowProfile)));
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
  return resolveCompartmentDividerHeight(params.compartments.dividerHeight, interiorHeight);
}

/** One run of a divider between two compartments, in mm from the interior's centre. */
interface DividerSegment {
  readonly axis: 'x' | 'y';
  /** Where its middle crosses the other axis. */
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly leans: boolean;
  /** What its angle and its lean multiply its level section by, at the same thickness. */
  readonly stretch: number;
}

export function dividerSegments(
  params: BinParams,
  innerW: number,
  innerD: number
): readonly DividerSegment[] {
  const { cols, rows, cells, dividerOverrides } = params.compartments;
  const overrides = buildOverrideLookup(dividerOverrides);
  const alongLine = (
    axis: DividerSegment['axis'],
    line: number,
    cellMm: number,
    count: number,
    pairAt: (index: number) => readonly [number, number]
  ): DividerSegment[] =>
    findPairAwareRuns(count, (index) => {
      const [a, b] = pairAt(index);
      return a === b ? null : overrideKey(a, b);
    }).map(({ start, end, pairKey }) => {
      const { offsetStart = 0, offsetEnd = 0, rakeDeg = 0 } = overrides.get(pairKey) ?? {};
      const length = (end - start) * cellMm;
      const from = (start - count / 2) * cellMm;
      return {
        axis,
        at: line + (offsetStart + offsetEnd) / 2,
        from,
        to: from + length,
        leans: rakeDeg !== 0,
        stretch: Math.hypot(
          1,
          (offsetEnd - offsetStart) / length,
          Math.tan((rakeDeg * Math.PI) / 180)
        ),
      };
    });

  const segments: DividerSegment[] = [];
  for (let col = 1; col < cols; col++) {
    segments.push(
      ...alongLine('y', (col / cols - 0.5) * innerW, innerD / rows, rows, (row) => [
        cells[row * cols + col - 1],
        cells[row * cols + col],
      ])
    );
  }
  for (let row = 1; row < rows; row++) {
    segments.push(
      ...alongLine('x', (row / rows - 0.5) * innerD, innerW / cols, cols, (col) => [
        cells[(row - 1) * cols + col],
        cells[row * cols + col],
      ])
    );
  }
  return segments;
}

/** The length of the dividers that the worker cuts a pattern into: it leaves a leaning one whole. */
export function patternedDividerLength(params: BinParams, innerW: number, innerD: number): number {
  return dividerSegments(params, innerW, innerD)
    .filter(({ leans }) => !leans)
    .reduce((sum, { from, to, stretch }) => sum + (to - from) * stretch, 0);
}

interface DividerCrossing {
  readonly x: number;
  readonly y: number;
  /**
   * The part of a `thickness` square that the segments meeting here cover
   * twice: half at a T, all of it at a cross.
   */
  readonly share: number;
}

export function dividerCrossings(
  { compartments }: BinParams,
  innerW: number,
  innerD: number
): readonly DividerCrossing[] {
  const { cols, rows, cells } = compartments;
  const crossings: DividerCrossing[] = [];
  for (let row = 1; row < rows; row++) {
    for (let col = 1; col < cols; col++) {
      const a = cells[(row - 1) * cols + col - 1];
      const b = cells[(row - 1) * cols + col];
      const c = cells[row * cols + col];
      const d = cells[row * cols + col - 1];
      const meeting = Number(a !== b) + Number(b !== c) + Number(c !== d) + Number(d !== a);
      if (meeting <= 2) continue;
      crossings.push({
        x: (col / cols - 0.5) * innerW,
        y: (row / rows - 0.5) * innerD,
        share: meeting / 2 - 1,
      });
    }
  }
  return crossings;
}
