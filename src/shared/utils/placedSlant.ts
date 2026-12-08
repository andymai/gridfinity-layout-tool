import type {
  Bin,
  DesignId,
  DesignSlantFacts,
  FractionalEdge,
  Layout,
  Rect,
  SlantConfig,
  SlantSide,
} from '@/core/types';
import { effectiveGridUnitMmY, gridUnits } from '@/core/types';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import type { OverhangConfig } from '@/shared/types/bin';
import { footprintsOverlap } from './collision';
import { resolveBinOverhang } from './drawerMargin';
import { edgeForPosition } from './fractionalEdge';
import { isTurnedPlacement, oppositeSide, sideInPlacement } from './placementTurn';
import {
  planSupportFor,
  slantPlanFor,
  slantSpanZFor,
  type SlantPlan,
  type SlantSpan,
} from './slantPlan';

export interface LinkedSlantFacts extends DesignSlantFacts {
  /** The design's own size, which a turned or not yet resynced placement can differ from. */
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  /** The base has no socket, so the lean starts at the bed. */
  readonly flatBase?: boolean;
  readonly fractionalEdgeX?: FractionalEdge;
  readonly fractionalEdgeY?: FractionalEdge;
}

/**
 * Registered from the shell, because the facts live in the bin-designer
 * registry. Undefined for a design the registry does not know, whose placed
 * slant then applies on its own.
 */
export type LinkedSlantResolver = (designId: DesignId) => LinkedSlantFacts | undefined;

let linkedSlantResolver: LinkedSlantResolver | null = null;

export function registerLinkedSlantResolver(resolver: LinkedSlantResolver | null): void {
  linkedSlantResolver = resolver;
}

/** A design's facts from the registry, or undefined where the registry does not know it. */
export function linkedDesignFacts(designId: DesignId): LinkedSlantFacts | undefined {
  return linkedSlantResolver?.(designId);
}

/** Runs `fn` as though one design's facts were `next` of them, to check a change before making it. */
export function withLinkedSlantFacts<T>(
  designId: DesignId,
  next: (facts: LinkedSlantFacts | undefined) => LinkedSlantFacts | undefined,
  fn: () => T
): T {
  const resolver = linkedSlantResolver;
  linkedSlantResolver = (id) => (id === designId ? next(resolver?.(id)) : resolver?.(id));
  try {
    return fn();
  } finally {
    linkedSlantResolver = resolver;
  }
}

export type SlantLayout = Pick<
  Layout,
  'drawer' | 'baseplateParams' | 'gridUnitMm' | 'gridUnitMmY' | 'heightUnitMm' | 'lowProfileBase'
>;

export interface PlacedSlant {
  readonly plan: SlantPlan;
  /** Where the lean starts and ends above the bed, in mm. */
  readonly span: SlantSpan;
  /** How far the top edge reaches past the footprint, in mm. */
  readonly topOffsetMm: number;
  /** The cells the end support stands on, past the lean side; null without one. */
  readonly support: Rect | null;
}

/** The lean as a print bed charges it: the top reaches past the footprint on the lean side. */
export function leanOverhang(slant: PlacedSlant): OverhangConfig {
  return { left: 0, right: 0, front: 0, back: 0, [slant.plan.side]: slant.topOffsetMm };
}

export function rectPastSide(rect: Rect, side: SlantSide, length: number): Rect {
  const { x, y, width, depth } = rect;
  const along = gridUnits(length);
  switch (side) {
    case 'back':
      return { x, y: gridUnits(y + depth), width, depth: along };
    case 'front':
      return { x, y: gridUnits(y - length), width, depth: along };
    case 'right':
      return { x: gridUnits(x + width), y, width: along, depth };
    case 'left':
      return { x: gridUnits(x - length), y, width: along, depth };
  }
}

const otherEdge = (edge: FractionalEdge | undefined): FractionalEdge | undefined =>
  edge === undefined ? undefined : edge === 'end' ? 'start' : 'end';

/** The linked design's facts, facing the drawer the way the bin stands. */
function placementFacts(bin: Bin): LinkedSlantFacts | undefined {
  const stored =
    bin.linkedDesignId !== undefined ? linkedSlantResolver?.(bin.linkedDesignId) : undefined;
  if (!stored) return undefined;
  // The design is built with its own edges, and the generator reads a missing one as 'end'.
  const facts: LinkedSlantFacts = {
    ...stored,
    fractionalEdgeX: stored.fractionalEdgeX ?? 'end',
    fractionalEdgeY: stored.fractionalEdgeY ?? 'end',
  };
  const standing = quarterTurnedFacts(bin, facts);
  if (!bin.halfTurned) return standing;
  return {
    ...standing,
    ...(standing.config
      ? { config: { ...standing.config, side: oppositeSide(standing.config.side) } }
      : {}),
    fractionalEdgeX: otherEdge(standing.fractionalEdgeX),
    fractionalEdgeY: otherEdge(standing.fractionalEdgeY),
  };
}

function quarterTurnedFacts(bin: Bin, facts: LinkedSlantFacts): LinkedSlantFacts {
  if (facts.width === undefined || facts.depth === undefined) return facts;
  if (!isTurnedPlacement(bin, { width: facts.width, depth: facts.depth })) return facts;
  return {
    ...facts,
    ...(facts.config
      ? { config: { ...facts.config, side: sideInPlacement(facts.config.side) } }
      : {}),
    // The quarter turn carries the design's +X side to the back and its +Y side to the left.
    fractionalEdgeX: otherEdge(facts.fractionalEdgeY),
    fractionalEdgeY: facts.fractionalEdgeX,
    ...(facts.gridUnitMmY !== undefined
      ? {
          gridUnitMm: facts.gridUnitMmY,
          gridUnitMmY: facts.gridUnitMm ?? CONSTRAINTS.GRID_UNIT_MM_DEFAULT,
        }
      : {}),
  };
}

/**
 * The slant a placed bin is exported with: its own, else its design's, unless
 * the design or the bin's own overhang keeps it upright, as the layout export
 * decides.
 */
export function placedSlant(
  bin: Bin,
  layout: SlantLayout,
  /**
   * A height the linked design may be resized to. The resize can still be
   * refused, so the support is sized from the taller of it and the design's.
   */
  resizedTo?: number
): PlacedSlant | null {
  const facts = placementFacts(bin);
  if (facts?.blocked) return null;
  const plan = slantPlanFor(bin.slant ?? facts?.config);
  if (!plan) return null;
  if (resolveBinOverhang(bin, layout.drawer, layout.baseplateParams) !== null) return null;

  // The export builds a linked design at its own height and in its own units,
  // which a placement keeps until the next resync and the layout's can differ from.
  const units = facts
    ? {
        gridUnitMm: facts.gridUnitMm ?? CONSTRAINTS.GRID_UNIT_MM_DEFAULT,
        gridUnitMmY: facts.gridUnitMmY ?? facts.gridUnitMm ?? CONSTRAINTS.GRID_UNIT_MM_DEFAULT,
        heightUnitMm: facts.heightUnitMm ?? CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT,
      }
    : {
        gridUnitMm: layout.gridUnitMm,
        gridUnitMmY: effectiveGridUnitMmY(layout),
        heightUnitMm: layout.heightUnitMm,
      };
  const span = slantSpanZFor({
    flatBase: facts?.flatBase === true,
    lowProfile: layout.lowProfileBase === true,
    height:
      resizedTo !== undefined
        ? Math.max(resizedTo, facts?.height ?? resizedTo)
        : (facts?.height ?? bin.height),
    heightUnitMm: units.heightUnitMm,
    extraWallHeightMm: facts?.extraWallMm,
  });
  const topOffsetMm = plan.k * Math.max(0, span.topZ - span.pivotZ);
  if (!plan.endSupport) return { plan, span, topOffsetMm, support: null };
  const support = planSupportFor(plan, {
    ...span,
    width: bin.width,
    depth: bin.depth,
    fractionalEdgeX:
      facts?.fractionalEdgeX ??
      edgeForPosition(bin.x, layout.drawer.width, layout.drawer.fractionalEdgeX),
    fractionalEdgeY:
      facts?.fractionalEdgeY ??
      edgeForPosition(bin.y, layout.drawer.depth, layout.drawer.fractionalEdgeY),
    gridUnitMm: units.gridUnitMm,
    gridUnitMmY: units.gridUnitMmY,
  });
  return {
    plan,
    span,
    topOffsetMm,
    support: support ? rectPastSide(bin, plan.side, support.lengthU) : null,
  };
}

/** The linked design's own slant, facing the drawer, which a placed slant replaces. */
export function linkedDesignSlant(bin: Bin): SlantConfig | undefined {
  const facts = placementFacts(bin);
  return facts?.blocked ? undefined : facts?.config;
}

/** What keeps a placed bin upright whatever slant it is given, if anything. */
export function slantHeldUprightBy(bin: Bin, layout: SlantLayout): 'design' | 'overhang' | null {
  if (placementFacts(bin)?.blocked) return 'design';
  return resolveBinOverhang(bin, layout.drawer, layout.baseplateParams) !== null
    ? 'overhang'
    : null;
}

/** The bin's footprint, plus its end support's cells when it has one. */
export function slantZone(bin: Bin, layout: SlantLayout): { slanted: boolean; rects: Rect[] } {
  const slant = placedSlant(bin, layout);
  return {
    slanted: slant !== null,
    rects: slant?.support ? [bin, slant.support] : [bin],
  };
}

export interface SlantConflict {
  readonly kind: 'collision' | 'stacked';
  readonly with: Bin;
}

function overlapsAny(a: readonly Rect[], b: readonly Rect[]): boolean {
  return a.some((r) => b.some((s) => footprintsOverlap(r, s)));
}

/**
 * Where `candidate`, slanted as `own`, breaks a slanted bin's room: an end
 * support on another bin's cells, or anything on another layer over or under a
 * slanted bin and its support, since a sheared top carries nothing and stands
 * on the plate. Same-layer footprint overlap and the support's bounds are the
 * footprint check's. `skip` names bins left out, such as the one the candidate
 * replaces.
 */
export function slantConflicts(
  candidate: Bin,
  own: PlacedSlant | null,
  layout: SlantLayout & Pick<Layout, 'bins'>,
  skip: (other: Bin) => boolean = () => false,
  zoneOf: (other: Bin) => ReturnType<typeof slantZone> = (other) => slantZone(other, layout)
): SlantConflict[] {
  const conflicts: SlantConflict[] = [];
  const ownSupport = own?.support ? [own.support] : [];
  const ownZone = [candidate, ...ownSupport];
  for (const other of layout.bins) {
    if (other.layerId === STAGING_ID || other.id === candidate.id || skip(other)) continue;
    const zone = zoneOf(other);
    if (other.layerId === candidate.layerId) {
      const theirSupport = zone.rects.slice(1);
      if (
        overlapsAny(ownSupport, [other, ...theirSupport]) ||
        overlapsAny([candidate], theirSupport)
      ) {
        conflicts.push({ kind: 'collision', with: other });
      }
    } else if ((own !== null || zone.slanted) && overlapsAny(ownZone, zone.rects)) {
      conflicts.push({ kind: 'stacked', with: other });
    }
  }
  return conflicts;
}
