import {
  BOX_CORNER_RADIUS,
  capSectionRadius,
  MIN_BODY_WALL_MM,
  safeSectionRect,
} from '@/shared/generation/generatorConstants';
import { hasSeatedLid, lidTopAboveRimMm } from '@/shared/printSettings/assembledHeight';
import { GRIDFINITY_SPEC, socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import {
  isNestingBase,
  LID_CORNER_RADIUS,
  LID_FIT_CLEARANCE,
  LIP_TIP_FLAT_MM,
  LIP_TIP_MM,
  resolveLidPlateThickness,
  resolveLipTip,
  resolveTileFloorThickness,
} from '@/shared/types/bin';
import type { BinParams, LipTipStyle } from '@/shared/types/bin';
import { binDimensions, collarHeightMm } from '@/shared/utils/binDimensions';
import { isPartialMask, MASK_CELL_SIZE } from '@/shared/utils/cellMask';
import type { CellMask } from '@/shared/utils/cellMask';
import {
  compartmentsBakeIntoShell,
  compartmentsCanBeBuilt,
  dividersRiseIntoLip,
} from '@/shared/utils/compartmentCavities';
import { builtFloorRaises } from '@/shared/utils/insideWallFloor';
import { binInteriorDimensions, cavityHeightMm } from '@/shared/utils/interiorDimensions';
import { interiorReliefActive } from '@/shared/utils/lidInteriorRelief';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { labelTabInteriorDims, planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { labelLipReservationMm } from '@/shared/constants/labelPlates';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { lidOuterFootprint } from '@/shared/utils/lidOuterFootprint';
import { hasOverhang, overhangExpansion, resolveOverhang } from '@/shared/utils/overhang';
import { buildsLabelTabs } from '@/shared/utils/placedCaption';
import { pullTabWallInset } from '@/shared/utils/pullTabPlan';
import { resolveSlant, slantSpanZ, slantTopOffsetMm } from '@/shared/utils/slantPlan';
import { isSlottedBody } from '@/shared/utils/slotFreeWalls';
import { resolveBinFloorMm, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

export interface DesignSizes {
  /**
   * The printed body's footprint with its overhang and its lean: the box around
   * the filled cells of a shaped footprint. The corner radius is of the upright
   * section.
   */
  readonly outer: {
    readonly width: number;
    readonly depth: number;
    /** Null for a shaped footprint, which has more than one kind of corner. */
    readonly cornerRadius: number | null;
    /** How far a leaning bin's top stands past its footprint; null when upright. */
    readonly lean: number | null;
  };
  /** The Inside line of the Dimensions readout, with the radius of the cavity's upright corners. */
  readonly cavity: {
    readonly width: number;
    readonly depth: number;
    readonly height: number;
    /** Null when an interior fillet past the shell's corner sets each compartment's own corner. */
    readonly cornerRadius: number | null;
  } | null;
  /** Heights in mm above the underside of the printed body. */
  readonly tops: {
    /** The base floor; a raised compartment floor stands higher. */
    readonly floor: number | null;
    readonly raisedFloors: { readonly lowest: number; readonly highest: number } | null;
    readonly dividers: number | null;
    /** The label tab shelves, under any retaining rim. */
    readonly tabs: number | null;
    readonly tabRims: number | null;
    readonly wall: number;
    /** The finished peak of the stacking lip. */
    readonly lip: number | null;
  };
  /** A lid that seats on the stacking lip; a sliding lid sits at or below the wall top. */
  readonly lid: {
    readonly width: number;
    readonly depth: number;
    /** Null for a shaped outline, which has more than one kind of corner. */
    readonly cornerRadius: number | null;
    readonly plateThickness: number;
    /** Its highest face above the finished top of the bin's stacking lip. */
    readonly aboveLip: number;
  } | null;
}

/**
 * How far the lip's tip finish takes its peak down. The peak sits between the
 * vertical outer face and the 45 degree inner chamfer: a chamfer of LIP_TIP_MM
 * tops out at its 45 degree end, a fillet of that radius at its crest.
 */
const LIP_TIP_DROP_MM: Readonly<Record<LipTipStyle, number>> = {
  sharp: 0,
  chamfer: LIP_TIP_MM * Math.SQRT1_2,
  round: LIP_TIP_MM * Math.SQRT2,
  flat: LIP_TIP_FLAT_MM,
};

/** The filled cells' span, in grid units across and deep. */
function filledSpan(mask: CellMask): { readonly across: number; readonly deep: number } {
  let minCol = mask.cols;
  let maxCol = -1;
  let minRow = mask.rows;
  let maxRow = -1;
  mask.cells.forEach((cell, index) => {
    if (cell !== 1) return;
    const col = index % mask.cols;
    const row = Math.floor(index / mask.cols);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
  });
  return {
    across: Math.max(0, maxCol - minCol + 1) * MASK_CELL_SIZE,
    deep: Math.max(0, maxRow - minRow + 1) * MASK_CELL_SIZE,
  };
}

/**
 * Fixed dividers of one height: a slotted bin prints its dividers apart, a
 * solid one has no cavity, and the lid relief cuts their tops back near the walls.
 */
function buildsDividers(params: BinParams): boolean {
  const { thickness, cells } = params.compartments;
  return (
    params.style !== 'solid' &&
    !isSlottedBody(params) &&
    !interiorReliefActive(params) &&
    !params.base.solid &&
    !isPartialMask(params.cellMask) &&
    thickness > 0 &&
    new Set(cells).size > 1
  );
}

/**
 * The sizes that the build uses, from params alone, so that a saved design that
 * is not open reads the same. Mirrors `deriveDimensions` (pipeline/context.ts)
 * and the box section of `boxBuilder.ts`; `designSizes.test.ts` holds the two
 * together and `designSizes.scenario.test.ts` measures the built mesh.
 */
export function designSizes(params: BinParams): DesignSizes {
  const { base } = params;
  const shaped = isPartialMask(params.cellMask);
  const expansion = overhangExpansion(resolveOverhang(shaped ? undefined : params.overhang));
  const grown = hasOverhang(resolveOverhang(shaped ? undefined : params.overhang));
  const { outerW, outerD, floorZ } = binDimensions(params);
  // A shaped footprint ends at its filled cells, with the clearance of the full grid.
  const span = isPartialMask(params.cellMask) ? filledSpan(params.cellMask) : null;
  const unusedW = span === null ? 0 : (params.width - span.across) * params.gridUnitMm;
  const unusedD =
    span === null ? 0 : (params.depth - span.deep) * (params.gridUnitMmY ?? params.gridUnitMm);
  const bodyW = outerW + (grown ? expansion.addW : 0) - unusedW;
  const bodyD = outerD + (grown ? expansion.addD : 0) - unusedD;
  const slant = resolveSlant(params);

  const socketless = base.style === 'flat' || base.style === 'lid';
  const tile = base.tile === true && !socketless;
  const totalH = params.height * params.heightUnitMm;
  const wallHeight = tile
    ? 0
    : socketless
      ? totalH
      : Math.max(totalH - socketHeightMm(base.lowProfile), MIN_BODY_WALL_MM);
  const wall =
    floorZ +
    wallHeight +
    (tile ? resolveTileFloorThickness(params.wallThickness) : 0) +
    (tile ? 0 : collarHeightMm(params));
  // The shear leans each point by its height over the pivot, and a tile is only its slab.
  const lean =
    slant === null
      ? null
      : tile
        ? slant.k * Math.max(0, wall - slantSpanZ(params).pivotZ)
        : slantTopOffsetMm(params);

  const inside = binInteriorDimensions(params);
  const shellCorner = Math.max(BOX_CORNER_RADIUS - params.wallThickness, 0);
  const cavity =
    inside === null
      ? null
      : {
          width: inside.widthMm,
          depth: inside.depthMm,
          height: inside.heightMm,
          // A Nesting floor cuts its mouth with the lid outline inset by the
          // lid's own corner radius, so the narrowest section has the
          // smallest corner that a section can have.
          cornerRadius: isNestingBase(params.base)
            ? safeSectionRect(inside.widthMm, inside.depthMm, 0).radius
            : interiorFilletRadiusMm(params) > shellCorner
              ? null
              : capSectionRadius(inside.widthMm, inside.depthMm, shellCorner),
        };

  const dims = labelTabInteriorDims(params);
  // The pipeline's interior also stands clear of a pull tab's thicker wall.
  const inset = pullTabWallInset(params);
  const interior =
    dims === null
      ? null
      : {
          innerW: dims.innerW - inset.left - inset.right,
          innerD: dims.innerD - inset.front - inset.back,
          interiorHeight: dims.interiorHeight,
          collarHeight: dims.collarHeight,
        };
  // Cut cavities leave dividers as tall as the wall; added divider walls stop at the interior's top.
  const dividers =
    interior !== null && buildsDividers(params) && compartmentsCanBeBuilt(params, interior)
      ? compartmentsBakeIntoShell(params, interior)
        ? wall
        : floorZ +
          resolveCompartmentDividerHeight(
            params.compartments.dividerHeight,
            interior.interiorHeight,
            dividersRiseIntoLip(params, interior)
          )
      : null;
  const layout =
    interior !== null && buildsLabelTabs(params) && !params.base.solid
      ? planLabelTabLayout(
          params,
          interior.innerW,
          interior.innerD,
          interior.interiorHeight,
          params.wallThickness
        )
      : null;
  const tabs =
    layout !== null && layout.plannedRows.some((row) => row.slots.length > 0)
      ? floorZ + layout.dims.shelfTopZ
      : null;

  const rim = labelLipReservationMm(params.label);
  // The cavity starts at the lowest raised floor when every compartment is raised.
  const floor = cavity === null ? null : wall - cavityHeightMm(params);
  const raises =
    interior === null || floor === null
      ? []
      : [...builtFloorRaises(params, resolveBinFloorMm(params), interior.interiorHeight).values()];
  const tipDrop = LIP_TIP_DROP_MM[resolveLipTip(base)];
  const lip = base.stackingLip ? wall + GRIDFINITY_SPEC.LIP_HEIGHT - tipDrop : null;
  const footprint = lidOuterFootprint(params);
  const lidW = footprint.widthMm - unusedW;
  const lidD = footprint.depthMm - unusedD;

  return {
    outer: {
      width: bodyW + (slant?.axis === 'x' ? (lean ?? 0) : 0),
      depth: bodyD + (slant?.axis === 'y' ? (lean ?? 0) : 0),
      cornerRadius: shaped ? null : safeSectionRect(bodyW, bodyD, BOX_CORNER_RADIUS).radius,
      lean,
    },
    cavity,
    tops: {
      floor,
      raisedFloors:
        floor === null || raises.length === 0
          ? null
          : { lowest: floor + Math.min(...raises), highest: floor + Math.max(...raises) },
      dividers,
      tabs,
      tabRims: tabs !== null && rim > 0 ? tabs + rim : null,
      wall,
      lip,
    },
    lid:
      hasSeatedLid(params) && shouldGenerateLid(params)
        ? {
            width: lidW,
            depth: lidD,
            cornerRadius: shaped
              ? null
              : safeSectionRect(lidW, lidD, LID_CORNER_RADIUS - LID_FIT_CLEARANCE).radius,
            plateThickness: resolveLidPlateThickness(params),
            aboveLip: lidTopAboveRimMm(params) + tipDrop,
          }
        : null,
  };
}
