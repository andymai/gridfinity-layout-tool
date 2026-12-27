import type { Bin, OverhangConfig, WallTaperSides } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BoxOverhang } from '@/shared/hooks/useBinGeometry';
import type { ItemKind } from '@/shared/types/item';
import { footprintRects } from './binShape';
import type { Footprint, FootprintRect } from './binShape';
import { designKindExtendsToMargin, resolveBinOverhang } from './drawerMargin';
import { linkedDesignFacts } from './linkedDesignFacts';
import { hasOverhang, resolveOverhang, taperBandLevels, taperInsetAt } from './overhang';
import type { SlantLayout } from './placedSlant';
import { overhangInPlacement } from './placementTurn';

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
  const wallMm = bin.height * layout.heightUnitMm;
  if (!hasOverhang(overhang) || wallMm <= 0) return {};

  const pitchX = layout.gridUnitMm;
  const pitchY = effectiveGridUnitMmY(layout);
  const { taper } = overhang;
  const bends = taper ? taperBandLevels(taper, wallMm, DEFAULT_BIN_PARAMS.wallThickness) : [0];
  const levels = bends[bends.length - 1] < wallMm ? [...bends, wallMm] : bends;
  return {
    overhang: levels.map((mm) => {
      const at = (side: 'left' | 'right' | 'front' | 'back'): number =>
        overhang[side] - (taper ? taperInsetAt(taper, taper[side], mm, wallMm) : 0);
      return {
        z: mm / pitchX,
        left: at('left') / pitchX,
        right: at('right') / pitchX,
        front: at('front') / pitchY,
        back: at('back') / pitchY,
      };
    }),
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
  return overhang.map((reach) => ({
    z: reach.z,
    left: left ? reach.left : 0,
    right: right ? reach.right : 0,
    front: front ? reach.front : 0,
    back: back ? reach.back : 0,
  }));
}
