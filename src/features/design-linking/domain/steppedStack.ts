/**
 * A stepped stack: bins with a low front on top of each other, each one grid
 * unit shorter than the bin below and with the backs in line, so that every
 * front stays open.
 */

import { CONSTRAINTS } from '@/core/constants';
import { isErr } from '@/core/result';
import { binId, gridUnits, heightUnits, layerId, SLANT_SIDES } from '@/core/types';
import type { Bin, DesignId, Layer, Layout, OverhangConfig, Rect, SlantSide } from '@/core/types';
import {
  paramsAtSize,
  placedBuildProblem,
  validateParamsCompartments,
} from '@/features/bin-designer';
import type { BinParams } from '@/features/bin-designer';
import { isSocketlessBase } from '@/shared/types/bin';
import { footprintsOverlap } from '@/shared/utils/collision';
import { lowFrontCorners, resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { hasOverhang, resolveOverhang } from '@/shared/utils/overhang';
import { isTurnedPlacement, placedSideInDesign } from '@/shared/utils/placementTurn';
import { canPlaceBin } from '@/shared/utils/validation';
import { differsFromDesign } from './linkageQueries';

export const STACK_MIN_BINS = 2;
export const STACK_MAX_BINS = 4;
/** A tier of half a unit is mostly slope, with little room for parts. */
const MIN_TIER_UNITS = 1;
/** Part of a bin's depth that the bin below must hold, or a load at its front tips it. */
const MIN_HELD_PART = 2 / 3;

/** Why the stack ends below {@link STACK_MAX_BINS}. */
export type StackLimit =
  | 'noLip'
  | 'occupied'
  | 'depth'
  | 'turned'
  | 'compartments'
  | 'height'
  | 'layers'
  | 'noRoom';

export interface StackTier {
  readonly rect: Rect;
  readonly params: BinParams;
  /** Index in the layout's layers. At or past their count, the stack adds the layer. */
  readonly layerIndex: number;
  /** The slope of the bin below reaches so far under this one that it can tip forward. */
  readonly canTip: boolean;
}

export interface SteppedStackPlan {
  /** The side of the drawer that the low fronts face. */
  readonly side: SlantSide;
  /** The bins to add, from the bottom up. The placed bin is not one of them. */
  readonly tiers: readonly StackTier[];
  readonly limit: StackLimit | null;
}

const runsAlongX = (side: SlantSide): boolean => side === 'left' || side === 'right';

function shorterRect(rect: Rect, side: SlantSide, by: number): Rect {
  const { x, y, width, depth } = rect;
  return runsAlongX(side)
    ? {
        x: gridUnits(side === 'left' ? x + by : x),
        y,
        width: gridUnits(width - by),
        depth,
      }
    : {
        x,
        y: gridUnits(side === 'front' ? y + by : y),
        width,
        depth: gridUnits(depth - by),
      };
}

/** The low side of an upper bin stands inside the stack, where no drawer margin is left to fill. */
export function withoutSide(overhang: OverhangConfig, side: SlantSide): OverhangConfig {
  const { taper } = overhang;
  return {
    ...overhang,
    [side]: 0,
    ...(taper
      ? {
          taper: {
            ...taper,
            [side]: 0,
            ...(taper.angleDeg ? { angleDeg: { ...taper.angleDeg, [side]: 0 } } : {}),
          },
        }
      : {}),
  };
}

function tierParams(params: BinParams, side: SlantSide, by: number): BinParams {
  const alongX = runsAlongX(side);
  return paramsAtSize(
    params.overhang ? { ...params, overhang: withoutSide(params.overhang, side) } : params,
    {
      width: params.width - (alongX ? by : 0),
      depth: params.depth - (alongX ? 0 : by),
      height: params.height,
    }
  );
}

function canTipOn(below: BinParams, above: BinParams): boolean {
  const lower = resolveLowFront(below);
  const upper = resolveLowFront(above);
  if (!lower || !upper) return false;
  return lower.spanMm - lowFrontCorners(lower).rim[0] < upper.spanMm * MIN_HELD_PART;
}

/** The bin as the layout stores it, linked to the design of its tier. */
export function tierBin(
  placed: Bin,
  tier: Pick<StackTier, 'rect' | 'params'>,
  side: SlantSide,
  layer: Layer['id'],
  design: DesignId
): Omit<Bin, 'id'> {
  const overhang = placed.overhang && withoutSide(placed.overhang, side);
  return {
    ...tier.rect,
    layerId: layer,
    height: heightUnits(tier.params.height),
    category: placed.category,
    label: '',
    notes: '',
    linkedDesignId: design,
    ...(placed.halfTurned ? { halfTurned: true } : {}),
    ...(placed.extendToMargin ? { extendToMargin: true } : {}),
    ...(placed.marginTaper ? { marginTaper: placed.marginTaper } : {}),
    ...(overhang && hasOverhang(resolveOverhang(overhang)) ? { overhang } : {}),
  };
}

/**
 * The bins that can stand on `placed`, up to {@link STACK_MAX_BINS} in all, or
 * null for a bin with four full walls or with another size than its design. `designs` holds the saved design of each
 * tier once there is one; until then a tier is checked as the placed design.
 */
export function planSteppedStack(
  placed: Bin,
  params: BinParams,
  layout: Layout,
  designs: readonly DesignId[] = []
): SteppedStackPlan | null {
  const low = resolveLowFront(params);
  const base = layout.layers.findIndex((layer) => layer.id === placed.layerId);
  if (!low || placed.linkedDesignId === undefined || base === -1) return null;
  if (differsFromDesign(placed, params)) return null;
  const side = SLANT_SIDES.find((s) => placedSideInDesign(s, placed, params) === low.side);
  if (!side) return null;

  const tiers: StackTier[] = [];
  const done = (limit: StackLimit | null): SteppedStackPlan => ({ side, tiers, limit });
  if (!params.base.stackingLip || isSocketlessBase(params.base.style)) return done('noLip');
  const above = new Set(layout.layers.slice(base + 1).map((layer) => layer.id));
  if (layout.bins.some((bin) => above.has(bin.layerId) && footprintsOverlap(bin, placed)))
    return done('occupied');

  const turned = isTurnedPlacement(placed, params);
  let stacked = layout;
  let below = params;
  for (let by = 1; by < STACK_MAX_BINS; by++) {
    if ((runsAlongX(side) ? placed.width : placed.depth) - by < MIN_TIER_UNITS)
      return done('depth');
    const at = tierParams(params, low.side, by);
    // A layout tells a turned bin by its swapped sides, which a square one does not have.
    if (turned && at.width === at.depth) return done('turned');
    if (isErr(validateParamsCompartments(at)) || placedBuildProblem(at) !== null)
      return done('compartments');
    const layerIndex = base + by;
    if (layerIndex >= CONSTRAINTS.LAYERS_MAX) return done('layers');
    if (layerIndex >= stacked.layers.length) {
      const layer: Layer = {
        id: layerId(`__stack_${String(by)}__`),
        name: '',
        height: heightUnits(params.height),
      };
      stacked = { ...stacked, layers: [...stacked.layers, layer] };
    }
    const tier: StackTier = {
      rect: shorterRect(placed, side, by),
      params: at,
      layerIndex,
      canTip: canTipOn(below, at),
    };
    const on = stacked.layers[layerIndex].id;
    const bin = tierBin(placed, tier, side, on, designs.at(by - 1) ?? placed.linkedDesignId);
    const fits = canPlaceBin(bin, on, stacked);
    if (!fits.valid) return done(fits.reason === 'exceeds_height' ? 'height' : 'noRoom');
    tiers.push(tier);
    stacked = {
      ...stacked,
      bins: [...stacked.bins, { ...bin, id: binId(`__stack_${String(by)}__`) }],
    };
    below = at;
  }
  return done(null);
}
