/**
 * Sliding-tray geometry resolver.
 *
 * Lives in `shared` so the bin designer's panel and the worker's builders read
 * ONE resolver: the panel explains a rejection with the same rule that produced
 * it. Pure and separate from the BREP builders so the relationship that actually
 * matters — that the tray is narrower than the track it runs in, by the
 * clearance, on every face — can be asserted without a kernel. Both the rail
 * fused onto the bin and the companion tray are derived from ONE call here, so
 * they cannot disagree about where the bearing surfaces are.
 *
 * Neither mount uses a tongue-and-groove. The tray's own floor is the runner:
 *
 *  - `interior` — two ledges protrude inward from the front/back walls. The
 *    tray's floor rests on them and the walls above the ledges guide it in Y.
 *  - `rim` — the same L, lifted to sit on top of the stacking lip: a shelf
 *    reaches inward over the opening and a guide stands outboard of it. The
 *    tray rides above every wall, so it crosses to an adjacent railed bin.
 *
 * Both mounts are therefore the same L-section rail (shelf to carry, guide to
 * locate) at two heights, and both hold the SAME bearing overlap,
 * `railProtrusionMm - clearanceMm`. An earlier `rim` sat the strips on the wall
 * band with the tray between them, which left the tray narrower than the
 * opening: it rested on nothing, dropped onto the lip's taper and was never
 * touched by the strips at all.
 *
 * Fewer mating faces means fewer places for a fit to go wrong, and nothing
 * here needs support material.
 */

import { GRIDFINITY_SPEC } from '@/shared/printSettings';
import { isNestingBase, isSocketlessBase } from '@/shared/types/bin';
import type { BinParams, PullTabOuterWall, SlideConfig } from '@/shared/types/bin';
import { hasShiftedDivider, interiorFilletBuilt } from '@/shared/utils/insideWallFloor';
import {
  INTERIOR_FILLET_FACE_RESERVE_MM,
  interiorFilletRadiusMm,
  narrowestCavitySpansMm,
} from '@/shared/utils/interiorFillet';
import { pullTabWallInset } from '@/shared/utils/pullTabPlan';
import { builtTaperInsetAt, resolveOverhang, type ResolvedTaper } from '@/shared/utils/overhang';
import { isSlottedBody } from '@/shared/utils/slotFreeWalls';
import {
  isLiteFloorOpen,
  resolveBinFloorMm,
  resolveCompartmentDividerHeight,
} from '@/shared/utils/slotMath';

// Mirrors `generatorConstants`, which lives in the generation feature and so
// cannot be imported here. This module is shared precisely so the panel can
// answer "why did nothing appear?" from the SAME resolver the worker builds
// from — the alternative is a second, drifting copy of the rules.
const LIP_HEIGHT = GRIDFINITY_SPEC.LIP_HEIGHT;
const LIP_TAPER_WIDTH = GRIDFINITY_SPEC.LIP_SMALL_TAPER + GRIDFINITY_SPEC.LIP_BIG_TAPER;
const BOX_CORNER_RADIUS = GRIDFINITY_SPEC.BOX_CORNER_RADIUS;

/**
 * One rail, as a cross-section in the YZ plane swept along X.
 *
 * A section rather than a box because a shelf's underside is chamfered 45deg
 * back to the wall it grows from. A square shelf is a 90deg cantilever running
 * the full length of the bin, which slicers can only produce with support or a
 * drooping first layer, and it measured ~490mm2 of support-needing area on a
 * 3-wide bin. The chamfer removes all of it.
 */
export interface SlideRailSection {
  readonly xMin: number;
  readonly xMax: number;
  /** Closed polygon of [y, z] points in bin-centred mm. */
  readonly section: readonly (readonly [number, number])[];
}

/** YZ extent of a rail section, for callers that only need its envelope. */
export function sectionBounds(bar: SlideRailSection): {
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
} {
  const ys = bar.section.map(([y]) => y);
  const zs = bar.section.map(([, z]) => z);
  return {
    yMin: Math.min(...ys),
    yMax: Math.max(...ys),
    zMin: Math.min(...zs),
    zMax: Math.max(...zs),
  };
}

/** Axis-aligned box helper, for the parts that genuinely are boxes. */
export function boxSection(
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  zMin: number,
  zMax: number
): SlideRailSection {
  return {
    xMin,
    xMax,
    section: [
      [yMin, zMin],
      [yMax, zMin],
      [yMax, zMax],
      [yMin, zMax],
    ],
  };
}

/**
 * A shelf growing inward from a wall, with its underside chamfered 45deg back
 * to that wall so nothing overhangs.
 *
 * @param wallY   the wall face the shelf grows from
 * @param inward  +1 when the shelf reaches toward +Y, -1 toward -Y
 * @param reach   how far it protrudes from the wall
 * @param top     Z of the bearing face
 * @param tip     thickness at the free tip
 * @param sink    extra depth at the wall, to bury the root in what it welds to
 */
export function shelfSection(
  xMin: number,
  xMax: number,
  wallY: number,
  inward: -1 | 1,
  reach: number,
  top: number,
  tip: number,
  sink = 0
): SlideRailSection {
  const tipY = wallY + inward * reach;
  return {
    xMin,
    xMax,
    section: [
      [wallY, top],
      [tipY, top],
      [tipY, top - tip],
      // 45deg run back to the wall: drop equals reach.
      [wallY, top - tip - reach - sink],
    ],
  };
}

/**
 * How far a `rim` shelf's underside falls from its tip to the inner wall face,
 * which it meets above `lowest`.
 */
function rimShelfDrop(reach: number, tipBottom: number, lowest: number): number {
  return Math.min(reach + RAIL_FUSION_MARGIN_MM, tipBottom - lowest - RAIL_FUSION_MARGIN_MM);
}

/**
 * A `rim` track: a shelf across the wall and out over the opening, with its
 * guide standing on it over the wall. One section, because a guide that meets
 * its shelf along an edge is a shell of its own, which `keepOuterShell` drops
 * from an export while the preview still draws it.
 *
 * The underside rises from the chamfer's foot at the inner face to just under
 * the rim at the outer one, because a tapered wall falls away below the rim.
 * On a short bin the foot stops above the body's underside, where the socket
 * begins. The chamfer then keeps its angle and ends in the floor slab, or,
 * where no floor reaches up to it, flattens so that it still ends at the wall.
 */
function rimTrackSection(
  ends: { readonly xMin: number; readonly xMax: number },
  wallY: { readonly outer: number; readonly inner: number },
  inward: -1 | 1,
  slide: Pick<SlideConfig, 'railProtrusionMm' | 'railThicknessMm'>,
  shelfTop: number,
  { floorMm, floorCutMm }: Pick<SlideGeometryInput, 'floorMm' | 'floorCutMm'>
): SlideRailSection {
  const { railProtrusionMm: reach, railThicknessMm: thickness } = slide;
  const tipY = wallY.inner + inward * reach;
  const tipBottom = shelfTop - thickness;
  const drop = rimShelfDrop(reach, tipBottom, floorCutMm);
  const foot = tipBottom - drop;
  const run = (reach * drop) / (reach + RAIL_FUSION_MARGIN_MM);
  const endsInFloor = foot < floorMm && reach - run > MIN_SECTION_EDGE_MM;
  return {
    ...ends,
    section: [
      [wallY.outer, shelfTop + thickness],
      [wallY.inner, shelfTop + thickness],
      [wallY.inner, shelfTop],
      [tipY, shelfTop],
      [tipY, tipBottom],
      ...(endsInFloor ? ([[tipY - inward * run, foot]] as const) : []),
      [wallY.inner, foot],
      [wallY.outer, tipBottom - RAIL_FUSION_MARGIN_MM],
    ],
  };
}

export interface SlideGeometry {
  /** Rail sections swept along X. Empty when the config produces no rail. */
  readonly rails: readonly SlideRailSection[];
  /** Companion tray outer footprint and height, in mm. */
  readonly tray: {
    readonly widthMm: number;
    readonly depthMm: number;
    readonly heightMm: number;
    readonly wallMm: number;
    /** Z the tray's underside sits at when placed on its track. */
    readonly restZ: number;
  } | null;
  /**
   * Why no geometry was produced, for the caller to surface. `null` when the
   * resolve succeeded.
   */
  readonly rejection: SlideRejection | null;
}

export type SlideRejection =
  | 'disabled'
  | 'bin-too-shallow'
  | 'bin-too-narrow'
  | 'tray-too-wide'
  | 'tray-too-thin'
  | 'rail-below-floor'
  /** A `rim` track has no drop to reduce: only a taller bin makes room for it. */
  | 'rim-too-low'
  /** A tapered wall stands in so far at the rails that they or the tray miss it. */
  | 'wall-tapers'
  | 'no-bearing'
  /** Slotted bins carry divider slots on the very walls the rail runs along. */
  | 'slot-conflict'
  /** Custom-shape (cellMask) bins: the rail has no polygon-edge mapping yet. */
  | 'unsupported-shape'
  /** A solid bin has no cavity, so a tray has nowhere to sit. */
  | 'no-cavity';

/** How round the upright corners of the cavity are, in mm. */
export interface CavityCorners {
  readonly shellMm: number;
  /** Below `filletTopMm`, where an interior fillet rounds them more. */
  readonly filletMm: number;
  readonly filletTopMm: number;
}

export interface SlideGeometryInput {
  readonly slide: SlideConfig;
  /** Style/shape gates. Resolved here so the panel and the worker agree. */
  readonly isSlotted?: boolean;
  readonly isSolid?: boolean;
  readonly isPolygon?: boolean;
  readonly innerW: number;
  readonly innerD: number;
  readonly wallThickness: number;
  /** How much a pull tab thickens each wall, toward the cavity. */
  readonly thickenedMm: Readonly<Record<PullTabOuterWall, number>>;
  /** Top of the floor slab, or 0 where the cavity opens into the feet. */
  readonly floorMm: number;
  /** Up to here a nesting base is cut open below the cavity, after the rails are in. 0 elsewhere. */
  readonly floorCutMm: number;
  readonly corners: CavityCorners;
  readonly taper: ResolvedTaper | null;
  readonly wallHeight: number;
  readonly collarHeight: number;
  readonly hasLip: boolean;
  readonly gridUnitMmX: number;
}

/** Smallest tray wall-to-wall interior that is worth generating, mm. */
const MIN_TRAY_INTERIOR_MM = 2;

/**
 * How far a `rim` strip is sunk below the nominal lip top so it always welds.
 *
 * A strip placed at exactly the nominal height meets the surface below it on a
 * shared face rather than a volume, and fuses as a DISCONNECTED island: still
 * watertight, still the right bounding box, still passes every structural
 * assertion, and the tray would ride on a part that falls off the print. The
 * margin is buried in the material below, so the track's height above the rim
 * is unchanged.
 *
 * A `rim` track and a stacking lip do not coexist — `flush` placement reports
 * `slideFlushNeedsNoLip` as a blocker — so the margin never has to reach past a
 * finished lip peak, which `base.lipTip` can lower by more than this.
 */
const RAIL_FUSION_MARGIN_MM = 0.5;

/** OCCT rejects a section whose neighbouring points coincide. */
const MIN_SECTION_EDGE_MM = 0.01;

/** The flattest underside that prints without support, as reach over drop. */
const MAX_REACH_PER_DROP = 1.5;

/**
 * End stops on a `rim` track, so the tray cannot run off the end.
 *
 * `interior` needs none: its travel is already bounded by the bin's own side
 * walls. Rim rails run the full length of the bin precisely so a neighbour's
 * track continues them, which is exactly what lets a tray keep going past the
 * last bin. Every mature sliding design surveyed has a stop of some kind.
 *
 * Sized to be clicked past by hand rather than to lock: the tray still lifts
 * straight out, so a stop that could not be overridden would only make the
 * thing harder to load.
 */
const END_STOP_HEIGHT_MM = 0.6;
const END_STOP_LENGTH_MM = 3;
/**
 * How far a stop bites into the shelf below it and the guide beside it.
 *
 * Sitting exactly ON those faces makes coplanar contact, which fuses into
 * non-manifold edges: the export stayed watertight and the bounding box was
 * unchanged, and only the manifold check caught it. Interpenetrating instead
 * gives the boolean a real volume to merge.
 */
const END_STOP_BITE_MM = 0.3;

/**
 * Highest an `interior` rail's top may sit.
 *
 * The stacking lip reaches `LIP_TAPER_WIDTH` BELOW its own base plane for the
 * angled support that blends it into the wall, so a rail placed against the
 * rim lands inside that taper: it either fuses into the lip and back-fills it
 * (the foot stops seating in a baseplate) or comes out silently thinner than
 * asked for. Neither is visible to a bounding-box or watertight check.
 */
export function interiorRailCeiling(wallHeight: number, hasLip: boolean): number {
  return hasLip ? wallHeight - LIP_TAPER_WIDTH : wallHeight;
}

/** Z the `rim` track stands on: the wall top, or the lip's top when there is one. */
export function rimTrackBaseZ(wallHeight: number, collarHeight: number, hasLip: boolean): number {
  return wallHeight + collarHeight + (hasLip ? LIP_HEIGHT : 0);
}

/**
 * A fillet keeps to half the narrowest span of its compartment, and ends at the
 * top of the dividers. A shifted divider moves that span, so the radius asked
 * for stands in for it.
 */
function cavityCorners(
  params: BinParams,
  cavity: { readonly innerW: number; readonly innerD: number }
): CavityCorners {
  const shellMm = Math.max(BOX_CORNER_RADIUS - params.wallThickness, 0);
  if (!interiorFilletBuilt(params)) return { shellMm, filletMm: shellMm, filletTopMm: 0 };
  const { cols, cells, dividerHeight } = params.compartments;
  const spans = hasShiftedDivider(params) ? null : narrowestCavitySpansMm(params, cavity);
  const inCorners = [0, cols - 1, cells.length - cols, cells.length - 1].map(
    (cell) => spans?.get(cells[cell]) ?? Infinity
  );
  const most = (Math.max(...inCorners) - INTERIOR_FILLET_FACE_RESERVE_MM) / 2;
  const divided = new Set(cells).size > 1;
  return {
    shellMm,
    filletMm: Math.max(shellMm, Math.min(interiorFilletRadiusMm(params), most)),
    filletTopMm: divided ? resolveCompartmentDividerHeight(dividerHeight, Infinity) : Infinity,
  };
}

/**
 * Resolver input from bin params plus resolved dimensions.
 *
 * Shared by the rail builder and the wall-pattern keep-out so the band the
 * pattern clears is derived from the SAME rail the pipeline fuses. Deriving it
 * twice is how a keep-out drifts off the thing it is protecting.
 */
export function slideInputFromDims(
  params: BinParams,
  dim: {
    innerW: number;
    innerD: number;
    wallHeight: number;
    collarHeight: number;
    hasLip: boolean;
    gridUnitMmX: number;
  },
  isPolygon: boolean
): SlideGeometryInput {
  const floorMm = isLiteFloorOpen(params) ? 0 : resolveBinFloorMm(params);
  return {
    slide: params.slide,
    isSlotted: isSlottedBody(params),
    isSolid:
      params.base.solid || (params.base.tile === true && !isSocketlessBase(params.base.style)),
    isPolygon,
    innerW: dim.innerW,
    innerD: dim.innerD,
    wallThickness: params.wallThickness,
    thickenedMm: pullTabWallInset(params),
    floorMm,
    floorCutMm: isNestingBase(params.base) ? floorMm : 0,
    corners: cavityCorners(params, dim),
    taper: resolveOverhang(params.overhang).taper,
    wallHeight: dim.wallHeight,
    collarHeight: dim.collarHeight,
    hasLip: dim.hasLip,
    gridUnitMmX: dim.gridUnitMmX,
  };
}

type TaperSide = 'front' | 'back' | 'left' | 'right';

/** How far the furthest of these walls stands in at height `z`. */
function wallStandsIn(input: SlideGeometryInput, z: number, sides: readonly TaperSide[]): number {
  const { taper, wallHeight, collarHeight, wallThickness } = input;
  if (!taper) return 0;
  const height = wallHeight + collarHeight;
  return Math.max(
    ...sides.map((side) => builtTaperInsetAt(taper, taper[side], z, height, wallThickness))
  );
}

/** True when a shelf that ends at height `foot` still ends inside every wall it meets. */
function shelfMeetsWalls(input: SlideGeometryInput, foot: number): boolean {
  const sides = ['front', 'back', 'left', 'right'] as const;
  return wallStandsIn(input, foot, sides) <= input.wallThickness / 2;
}

/** True when a tray at the middle of the cavity stands clear of its side walls and its corners. */
function trayClearsSides(input: SlideGeometryInput, trayWidth: number, restZ: number): boolean {
  const { shellMm, filletMm, filletTopMm } = input.corners;
  const corner = restZ < filletTopMm ? filletMm : shellMm;
  const besideTray = (input.innerW - trayWidth) / 2 - wallStandsIn(input, restZ, ['left', 'right']);
  if (besideTray < 0) return false;
  const beforeTray = input.slide.clearanceMm - wallStandsIn(input, restZ, ['front', 'back']);
  if (besideTray >= corner || beforeTray >= corner) return true;
  return Math.hypot(corner - besideTray, corner - beforeTray) <= corner;
}

export function resolveSlideGeometry(input: SlideGeometryInput): SlideGeometry {
  const { slide, innerW, innerD, wallThickness, wallHeight } = input;
  const none = (rejection: SlideRejection): SlideGeometry => ({
    rails: [],
    tray: null,
    rejection,
  });

  if (!slide.enabled) return none('disabled');

  // Style gates, resolved before any geometry so the panel can explain a bin
  // that produces nothing rather than leaving the user to guess.
  //
  // Slotted is the subtle one: `slotBuilder` cuts divider slots into the FRONT
  // and BACK walls, which is exactly where the rail runs, and the pipeline cuts
  // after it fuses — so the slots would notch the rail's bearing face.
  if (input.isSolid === true) return none('no-cavity');
  if (input.isSlotted === true) return none('slot-conflict');
  if (input.isPolygon === true) return none('unsupported-shape');

  const protrusion = slide.railProtrusionMm;
  const thickness = slide.railThicknessMm;
  const clearance = slide.clearanceMm;

  // The tray is held back from each guide by the clearance, so a shelf that
  // reaches in less than that carries nothing: the tray passes straight by it.
  // Same relationship for both mounts, which is why it is checked once here.
  if (protrusion <= clearance) return none('no-bearing');

  const trayWidth = slide.trayWidthUnits * input.gridUnitMmX - clearance;
  if (trayWidth <= MIN_TRAY_INTERIOR_MM) return none('bin-too-narrow');
  // Walls are checked against BOTH axes. Only checking depth let a thick wall
  // on a narrow tray collapse the cavity in X, and the builder then returned
  // the un-hollowed outer solid: a printable block that the resolver still
  // reported as a tray.
  if (trayWidth - 2 * slide.trayWallMm <= MIN_TRAY_INTERIOR_MM) return none('tray-too-thin');

  if (slide.railMount === 'interior') {
    const ceiling = interiorRailCeiling(wallHeight, input.hasLip);
    const railTop = Math.min(ceiling, wallHeight - slide.railDropMm);
    // The gusset's 45deg underside runs `protrusion` back to the wall, so the
    // rail reaches this far down where it meets the wall.
    const railBottom = railTop - thickness - protrusion;
    // The rail must stand clear of the floor slab, or it is a solid block
    // filling the cavity rather than a ledge.
    if (railBottom <= (input.floorMm || wallThickness)) return none('rail-below-floor');
    const trayMeetsWall = wallStandsIn(input, railTop, ['front', 'back']) > clearance;
    if (trayMeetsWall || !shelfMeetsWalls(input, railBottom)) return none('wall-tapers');
    if (!trayClearsSides(input, trayWidth, railTop)) return none('tray-too-wide');

    // Tray runs BETWEEN the front and back walls, riding on the ledges.
    const trayDepth = innerD - 2 * clearance;
    if (trayDepth - 2 * slide.trayWallMm <= MIN_TRAY_INTERIOR_MM) return none('bin-too-shallow');
    // Overlap onto each ledge must leave the tray with a floor between them.
    if (protrusion * 2 >= trayDepth) return none('bin-too-shallow');

    const rails: SlideRailSection[] = [
      shelfSection(-innerW / 2, innerW / 2, -innerD / 2, 1, protrusion, railTop, thickness),
      shelfSection(-innerW / 2, innerW / 2, innerD / 2, -1, protrusion, railTop, thickness),
    ];

    return {
      rails,
      tray: {
        widthMm: trayWidth,
        depthMm: trayDepth,
        heightMm: slide.trayDepthMm,
        wallMm: slide.trayWallMm,
        // Resting ON the shelf, not floating a clearance above it: clearance
        // is a SIDE gap, and gravity settles the tray onto its shelf. Both
        // mounts report the shelf top so the bearing check reads the same.
        restZ: railTop,
      },
      rejection: null,
    };
  }

  // `rim`: the interior L lifted onto the lip. The shelf reaches inward over
  // the opening to carry the tray; the guide stands on the wall band outboard
  // of it to locate the tray in Y. Sitting above every wall is what lets the
  // tray cross to a neighbouring railed bin.
  const baseZ = rimTrackBaseZ(wallHeight, input.collarHeight, input.hasLip);
  // Keep the bars on the straight part of the wall: the footprint's corners are
  // arcs of BOX_CORNER_RADIUS, and a bar run into them would hang off the
  // silhouette. The gap is also what lets a neighbour's rail pick the track up.
  const { front, back, left, right } = input.thickenedMm;
  const endInset = BOX_CORNER_RADIUS - wallThickness;
  const ends = { xMin: endInset - innerW / 2 - left, xMax: innerW / 2 + right - endInset };
  const { xMin, xMax } = ends;
  if (xMax <= xMin) return none('bin-too-narrow');

  const innerHalf = innerD / 2;
  const outerHalf = innerHalf + wallThickness;
  const shelfInnerY = innerHalf - protrusion;
  if (shelfInnerY <= 0) return none('bin-too-shallow');

  const shelfTop = baseZ + thickness;
  const drop = rimShelfDrop(protrusion, shelfTop - thickness, input.floorCutMm);
  const foot = shelfTop - thickness - drop;
  if (drop <= 0 || (foot >= input.floorMm && protrusion > MAX_REACH_PER_DROP * drop)) {
    return none('rim-too-low');
  }
  if (!shelfMeetsWalls(input, foot)) return none('wall-tapers');

  const trayDepth = innerD - 2 * clearance;
  if (trayDepth - 2 * slide.trayWallMm <= MIN_TRAY_INTERIOR_MM) return none('bin-too-shallow');

  const track = (outer: number, inner: number, inward: -1 | 1): SlideRailSection =>
    rimTrackSection(ends, { outer, inner }, inward, slide, shelfTop, input);
  const rails: SlideRailSection[] = [
    track(-outerHalf - front, -innerHalf, 1),
    track(outerHalf + back, innerHalf, -1),
  ];

  // End stops sit ON the shelf at both extremities, inside the guides, so they
  // meet the tray's floor edge rather than its wall.
  const stopLen = Math.min(END_STOP_LENGTH_MM, (xMax - xMin) / 2);
  for (const sign of [-1, 1] as const) {
    for (const side of [-1, 1] as const) {
      // Inset from the very end: three solids terminating on one plane makes a
      // T-junction the fuse resolves as a non-manifold edge, and a stop flush
      // with the end has nothing for the tray to seat against anyway.
      rails.push(
        boxSection(
          sign < 0 ? xMin + END_STOP_BITE_MM : xMax - END_STOP_BITE_MM - stopLen,
          sign < 0 ? xMin + END_STOP_BITE_MM + stopLen : xMax - END_STOP_BITE_MM,
          // Kept strictly on the shelf's EXPOSED top (inboard of the guide) so
          // each stop interpenetrates exactly one solid. Reaching the guide as
          // well makes a three-way junction the fuse leaves non-manifold.
          side < 0 ? -innerHalf + END_STOP_BITE_MM : shelfInnerY,
          side < 0 ? -shelfInnerY : innerHalf - END_STOP_BITE_MM,
          shelfTop - END_STOP_BITE_MM,
          shelfTop + END_STOP_HEIGHT_MM
        )
      );
    }
  }

  return {
    rails,
    tray: {
      widthMm: trayWidth,
      depthMm: trayDepth,
      heightMm: slide.trayDepthMm,
      wallMm: slide.trayWallMm,
      restZ: shelfTop,
    },
    rejection: null,
  };
}

/**
 * The band a wall pattern must keep clear so the rail survives.
 *
 * The pipeline fuses before it pattern-cuts, so a hex pattern carves straight
 * through an already-fused rail and the feature silently ceases to exist. Any
 * feature living on a wall needs a matching keep-out, and this is the rail's;
 * `buildHandleClipBoxes` adds CUTOUT_BORDER_WIDTH around whatever it is given, so
 * the rail also gets solid material to bond to.
 *
 * Returns null when this wall carries no rail. Only the front and back walls
 * ever do — the rail runs along X.
 */
export function slidePatternKeepOut(
  geometry: SlideGeometry,
  side: string
): { readonly centerZ: number; readonly height: number; readonly width: number } | null {
  if (side !== 'front' && side !== 'back') return null;
  if (geometry.rails.length === 0) return null;
  const bounds = geometry.rails.map(sectionBounds);
  const zMin = Math.min(...bounds.map((b) => b.zMin));
  const zMax = Math.max(...bounds.map((b) => b.zMax));
  const width = Math.max(...geometry.rails.map((r) => r.xMax - r.xMin));
  return { centerZ: (zMin + zMax) / 2, height: zMax - zMin, width };
}
