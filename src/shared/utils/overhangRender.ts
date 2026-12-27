import type { Bin, OverhangConfig, WallTaperSides } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import type { BoxOverhang, BoxReach } from '@/shared/hooks/useBinGeometry';
import type { ItemKind } from '@/shared/types/item';
import { footprintRects } from './binShape';
import type { Footprint, FootprintRect } from './binShape';
import { designKindExtendsToMargin, resolveBinOverhang } from './drawerMargin';
import { linkedDesignFacts } from './linkedDesignFacts';
import { hasOverhang, resolveOverhang, taperBandLevels, taperInsetAt } from './overhang';
import type { SlantLayout } from './placedSlant';
import { overhangInPlacement } from './placementTurn';

const NO_SIDES: WallTaperSides = { left: 0, right: 0, front: 0, back: 0 };
/** The height of the slope that stands in for the flat underside of the body. */
const LEDGE_MM = 0.02;

/** What the registry knows of a linked design before its params load. */
export interface OverhangDesign {
  readonly kind?: ItemKind;
  /** How far the design's own overhang reaches, on its own sides. */
  readonly overhangMm?: WallTaperSides;
}

/** The overhang a bin prints with: the placement's, else its design's own. */
function printedOverhang(
  bin: Bin,
  layout: SlantLayout,
  design: OverhangDesign | undefined
): OverhangConfig | undefined {
  // Only a parametric bin is built with an overhang, and a knife rest prints with its block.
  if (bin.pairRole === 'rest' || !designKindExtendsToMargin(design?.kind)) return undefined;
  const placed = resolveBinOverhang(bin, layout, design?.kind);
  if (placed) return placed;
  if (bin.linkedDesignId === undefined || !design?.overhangMm) return undefined;
  const { width = bin.width, depth = bin.depth } = linkedDesignFacts(bin.linkedDesignId) ?? {};
  return overhangInPlacement(design.overhangMm, bin, { width, depth });
}

/**
 * A bin's overhang as the 3D preview's stylized box and the marks around a bin
 * take it. The mesh of a linked design brings its own.
 */
export function overhangRenderFields(
  bin: Bin,
  layout: SlantLayout,
  design?: OverhangDesign
): { overhang?: BoxOverhang } {
  const overhang = resolveOverhang(printedOverhang(bin, layout, design));
  const facts =
    bin.linkedDesignId === undefined ? undefined : linkedDesignFacts(bin.linkedDesignId);
  const bodyMm = facts?.flatBase === true ? 0 : socketHeightMm(layout.lowProfileBase);
  const wallMm = bin.height * layout.heightUnitMm - bodyMm;
  if (!hasOverhang(overhang) || wallMm <= 0) return {};

  const pitchX = layout.gridUnitMm;
  const pitchY = effectiveGridUnitMmY(layout);
  const reach = (mm: number, sides: WallTaperSides): BoxReach => ({
    z: mm / pitchX,
    left: sides.left / pitchX,
    right: sides.right / pitchX,
    front: sides.front / pitchY,
    back: sides.back / pitchY,
  });
  const { taper } = overhang;
  const sidesAt = (mm: number): WallTaperSides => {
    const at = (side: keyof WallTaperSides): number =>
      overhang[side] - (taper ? taperInsetAt(taper, taper[side], mm, wallMm) : 0);
    return { left: at('left'), right: at('right'), front: at('front'), back: at('back') };
  };
  const bends = taper ? taperBandLevels(taper, wallMm, DEFAULT_BIN_PARAMS.wallThickness) : [0];
  const levels = bends[bends.length - 1] < wallMm ? [...bends, wallMm] : bends;
  const body = levels.map((mm) => reach(bodyMm + mm, sidesAt(mm)));
  if (bodyMm === 0) return { overhang: { bodyZ: 0, reaches: body } };
  // The generator widens the body only. The feet stay on their cells, unless the
  // overhang has feet of its own.
  const feet = overhang.feet ? sidesAt(0) : NO_SIDES;
  return {
    overhang: {
      bodyZ: bodyMm / pitchX,
      reaches: [reach(0, feet), reach(bodyMm - LEDGE_MM, feet), ...body],
    },
  };
}

/** What one rectangle of a custom shape takes of the overhang: its sides on the shape's outer edge. */
export function partOverhang(
  overhang: BoxOverhang,
  footprint: Footprint,
  part: FootprintRect
): BoxOverhang {
  const rects = footprintRects(footprint);
  const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
  const left = same(part.x, Math.min(...rects.map((r) => r.x)));
  const right = same(part.x + part.width, Math.max(...rects.map((r) => r.x + r.width)));
  const front = same(part.y, Math.min(...rects.map((r) => r.y)));
  const back = same(part.y + part.depth, Math.max(...rects.map((r) => r.y + r.depth)));
  const reaches = overhang.reaches.map((reach) => ({
    z: reach.z,
    left: left ? reach.left : 0,
    right: right ? reach.right : 0,
    front: front ? reach.front : 0,
    back: back ? reach.back : 0,
  }));
  return { bodyZ: overhang.bodyZ, reaches };
}
