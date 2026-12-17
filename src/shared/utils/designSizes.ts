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
  resolveLidPlateThickness,
  resolveTileFloorThickness,
} from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { binDimensions, collarHeightMm } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  compartmentsBakeIntoShell,
  compartmentsCanBeBuilt,
} from '@/shared/utils/compartmentCavities';
import { binInteriorDimensions } from '@/shared/utils/interiorDimensions';
import { labelTabInteriorDims, planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { lidOuterFootprint } from '@/shared/utils/lidOuterFootprint';
import { hasOverhang, overhangExpansion, resolveOverhang } from '@/shared/utils/overhang';
import { buildsLabelTabs } from '@/shared/utils/placedCaption';
import { pullTabWallInset } from '@/shared/utils/pullTabPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

export interface DesignSizes {
  /** The printed body's footprint with its overhang, and the radius of its upright corners. */
  readonly outer: {
    readonly width: number;
    readonly depth: number;
    /** Null for a shaped footprint, which has more than one kind of corner. */
    readonly cornerRadius: number | null;
  };
  /** The Inside line of the Dimensions readout, with the radius of the cavity's upright corners. */
  readonly cavity: {
    readonly width: number;
    readonly depth: number;
    readonly height: number;
    readonly cornerRadius: number;
  } | null;
  /** Heights in mm above the underside of the printed body. */
  readonly tops: {
    readonly floor: number | null;
    readonly dividers: number | null;
    readonly tabs: number | null;
    readonly wall: number;
    readonly lip: number | null;
  };
  /** A lid that seats on the stacking lip; a sliding lid sits at or below the wall top. */
  readonly lid: {
    readonly width: number;
    readonly depth: number;
    readonly cornerRadius: number;
    readonly plateThickness: number;
    /** Its highest face above the top of the bin's stacking lip. */
    readonly aboveLip: number;
  } | null;
}

/** Fixed dividers: a slotted bin prints its dividers apart, and a solid one has no cavity. */
function buildsDividers(params: BinParams): boolean {
  const { thickness, cells } = params.compartments;
  return (
    params.style === 'standard' &&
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
  const bodyW = outerW + (grown ? expansion.addW : 0);
  const bodyD = outerD + (grown ? expansion.addD : 0);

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

  const inside = binInteriorDimensions(params);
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
            : capSectionRadius(
                inside.widthMm,
                inside.depthMm,
                Math.max(BOX_CORNER_RADIUS - params.wallThickness, 0)
              ),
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
            interior.interiorHeight
          )
      : null;
  const layout =
    interior !== null && buildsLabelTabs(params)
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

  const lip = base.stackingLip ? wall + GRIDFINITY_SPEC.LIP_HEIGHT : null;
  const footprint = lidOuterFootprint(params);

  return {
    outer: {
      width: bodyW,
      depth: bodyD,
      cornerRadius: shaped ? null : safeSectionRect(bodyW, bodyD, BOX_CORNER_RADIUS).radius,
    },
    cavity,
    tops: {
      floor: cavity === null ? null : wall - cavity.height,
      dividers,
      tabs,
      wall,
      lip,
    },
    lid: hasSeatedLid(params)
      ? {
          width: footprint.widthMm,
          depth: footprint.depthMm,
          cornerRadius: LID_CORNER_RADIUS - LID_FIT_CLEARANCE,
          plateThickness: resolveLidPlateThickness(params),
          aboveLip: lidTopAboveRimMm(params),
        }
      : null,
  };
}
