/** Clips that let a spanning label tab clear the dividers it crosses. */

import { box } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import {
  BOX_CORNER_RADIUS,
  LIP_SMALL_TAPER,
  LIP_TAPER_WIDTH,
  lipSupportDepthMm,
} from './generatorConstants';

/**
 * A footprint a wall-to-wall shelf passes over, in the bin-interior frame.
 * `zMin` is the shelf underside: divider material from there up is what the
 * shelf would otherwise collide with.
 */
export interface SpanningDividerClip {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
  /** Where the clip stops. Without it, the clip runs to the top of the caller's cut. */
  readonly zMax?: number;
}

/**
 * Where a full-width shelf crosses the column dividers.
 *
 * `planSpanningTabAtRow` already assumes those dividers "pass beneath" the
 * span — but nothing ever shortened them, so they ran to the interior ceiling
 * and stood proud of any shelf sunk below it (a click-in socket's stacking
 * relief, or an explicit `label.height`), splitting the one continuous label
 * surface the feature exists to provide.
 *
 * Derived from the same layout plan the shelves themselves are built from, so
 * the clip and the shelf cannot drift apart.
 *
 * A stacking lip thicker than the wall hangs over the interior, and its angled
 * support comes down past the shelf. On the shell path the clip cuts the whole
 * body, so a clip over that band would cut the lip off the wall. The full
 * footprint thus stops at the support's lowest point, and only the part clear
 * of the band runs to the top. `wallHeight` is the interior ceiling, which sits
 * `LIP_SMALL_TAPER` under the lip's base plane.
 */
export function planSpanningDividerClips(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number,
  wallThickness: number
): SpanningDividerClip[] {
  if (!params.label.enabled) return [];
  const layout = planLabelTabLayout(params, innerW, innerD, wallHeight, wallThickness);
  if (!layout) return [];
  // Per-compartment tabs are bounded by the dividers rather than crossing
  // them, so there is nothing to clip.
  if (!layout.spansRows) return [];

  const { dims } = layout;
  const zMin = dims.shelfTopZ - dims.shelfT;
  const band = params.base.stackingLip ? Math.max(0, LIP_TAPER_WIDTH - wallThickness) : 0;
  const bandBottomZ = wallHeight + LIP_SMALL_TAPER - lipSupportDepthMm(wallThickness);
  // The lip's opening and the interior have round corners, and a box corner there would cut
  // them. No column divider stands that near a side wall, so both clips stop short of the arcs.
  const xLimit = innerW / 2 - Math.max(BOX_CORNER_RADIUS - wallThickness, 0);
  const yLimit = innerD / 2 - band;
  const clips: SpanningDividerClip[] = [];
  for (const row of layout.plannedRows) {
    const depthSign = row.anchor === 'back' ? -1 : 1;
    for (const slot of row.slots) {
      const yEnd = slot.positionY + depthSign * dims.tabDepth;
      const full = {
        xMin: slot.tabXStart,
        xMax: slot.tabXStart + slot.tabWidth,
        yMin: Math.min(slot.positionY, yEnd),
        yMax: Math.max(slot.positionY, yEnd),
        zMin,
      };
      if (band === 0) {
        clips.push(full);
        continue;
      }
      const xMin = Math.max(full.xMin, -xLimit);
      const xMax = Math.min(full.xMax, xLimit);
      if (bandBottomZ > zMin) clips.push({ ...full, xMin, xMax, zMax: bandBottomZ });
      clips.push({
        xMin,
        xMax,
        yMin: Math.max(full.yMin, -yLimit),
        yMax: Math.min(full.yMax, yLimit),
        zMin,
      });
    }
  }
  return clips;
}

/**
 * Cut tools for a clip set, each running from the shelf underside to `topZ`.
 *
 * `topZ` must clear whatever the caller is cutting (the interior ceiling, or a
 * collared rim) — the box only has to swallow the divider top, and overshooting
 * upward hits empty space.
 */
export function buildSpanningDividerClipTools(
  clips: readonly SpanningDividerClip[],
  topZ: number,
  offsetX = 0,
  offsetY = 0
): Shape3D[] {
  const tools: Shape3D[] = [];
  for (const c of clips) {
    const height = Math.min(topZ, c.zMax ?? topZ) - c.zMin;
    if (height <= 0) continue;
    const w = c.xMax - c.xMin;
    const d = c.yMax - c.yMin;
    if (w <= 0 || d <= 0) continue;
    tools.push(
      box(w, d, height, {
        at: [(c.xMin + c.xMax) / 2 + offsetX, (c.yMin + c.yMax) / 2 + offsetY, c.zMin + height / 2],
      })
    );
  }
  return tools;
}

/** Cache-key segment for a clip set. Empty string when nothing is clipped. */
export function spanningDividerClipsKey(clips: readonly SpanningDividerClip[]): string {
  if (clips.length === 0) return '';
  return clips
    .map((c) =>
      [c.xMin, c.xMax, c.yMin, c.yMax, c.zMin, c.zMax ?? Infinity]
        .map((n) => n.toFixed(3))
        .join(',')
    )
    .join(';');
}
