/**
 * Shared type and constant definitions for the wall pattern pipeline.
 *
 * Split out so `wallPatternBuilder` (orchestrator), `wallPatternCompound`
 * (base hex compounds), and `wallPatternClips` (cutout/handle/ramp clipping)
 * can all import without a circular dependency.
 */

import type { HandleSegment, HandleWallDef } from '@/shared/utils/handleCutoutClip';
import type { WallCutoutShape } from '@/shared/types/bin';
import type { CutoutCornerRadii } from '@/shared/utils/wallCutoutPosition';
import type { LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import type { RampZone } from './dividerBlendBuilder';

/** Cache name for the uncut per-wall hex compound (shared across cutout/handle/ramp nudges). */
export const WALL_PATTERN_BASE_CACHE = 'wallPatternBase';
/** Cache name for the post-clip per-wall compound (varies with cutout/handle/ramp params). */
export const WALL_PATTERN_CLIPPED_CACHE = 'wallPatternClipped';

/** Cache name for the uncut whole-perimeter kumiko wrap compound. */
export const KUMIKO_WRAP_BASE_CACHE = 'kumikoWrapBase';
/** Cache name for the post-clip kumiko wrap compound (varies with clip params). */
export const KUMIKO_WRAP_CLIPPED_CACHE = 'kumikoWrapClipped';

/** Pre-computed cutout clipping parameters passed to applyWallPatternClips. */
export interface CutoutClipParams {
  readonly cutoutCfg: {
    enabled: boolean;
    widthMm: number | null;
    width: number;
    depth: number;
    alignment: 'left' | 'center' | 'right';
    offset: number;
  };
  readonly cutWidth: number;
  readonly userCutHeight: number;
  readonly expandedWidth: number;
  readonly expandedHeight: number;
  readonly clipOvershoot: number;
  /** The part of `clipOvershoot` that is collar. */
  readonly collarHeight: number;
  readonly clipExtrudeDepth: number;
  readonly wallHeight: number;
  readonly wallSpan: number;
  readonly wallShape: WallCutoutShape;
  readonly wallThickness: number;
  /**
   * The cut's resolved corner radii. The clip has to carry them or a rounded
   * shoulder leaves hex prisms standing in the flare it just widened.
   */
  readonly radii: CutoutCornerRadii;
}

/** Pre-computed handle clipping parameters for a single wall. */
export interface HandleClipParams {
  readonly segments: HandleSegment[];
  readonly effectiveHeight: number;
  readonly centerZ: number;
  readonly clipExtrudeDepth: number;
  /** Handle wall positioning (uses handleBuilder convention, not pattern descriptor). */
  readonly handleWall: HandleWallDef;
}

/** Pre-computed ramp zone clipping parameters for a single wall. */
export interface RampZoneClipParams {
  readonly zones: readonly RampZone[];
  readonly clipExtrudeDepth: number;
  readonly wallHeight: number;
  /** Border width for clip boxes — max(CUTOUT_BORDER_WIDTH, shapeRadius)
   *  so hex prisms don't extend into divider walls at junctions. */
  readonly border: number;
}

/** Everything one wall's pattern must stay clear of. */
export interface WallPatternClips {
  readonly clip: CutoutClipParams | null;
  readonly handleClip: HandleClipParams | null;
  readonly textClip: HandleClipParams | null;
  /** Keep-out for the sliding-tray rail, which the pattern would otherwise cut away. */
  readonly slideClip: HandleClipParams | null;
  /** Keep-out for each label slot's boss and frame, fused and cut around the pattern. */
  readonly labelSlotClip: HandleClipParams | null;
  readonly rampClip: RampZoneClipParams | null;
  /** The low front, when it takes part of this wall. */
  readonly lowFrontClip: LowFrontPlan | null;
}
