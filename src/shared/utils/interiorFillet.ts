/**
 * How far the interior fillet reaches, for the features that must stay clear
 * of it: pattern holes cut through a wall or divider would notch the rounding
 * where it climbs the face, and a floor pattern would leave half-holes in it.
 *
 * Upper bounds from the design alone. The worker clamps each compartment's
 * radius further, so a margin read from here never falls short of the solid.
 */

import { DESIGNER_CONSTRAINTS, GRIDFINITY } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { MASK_CELL_SIZE, isPartialMask } from '@/shared/utils/cellMask';

/**
 * The radius the control starts at: the shell's own inner corner, rounded down
 * to the control's step, so the fillet meets the bin's corners without a lip.
 */
export function defaultInteriorFilletMm(wallThickness: number): number {
  const shellCorner = GRIDFINITY.BOX_CORNER_RADIUS - wallThickness;
  const stepped = Math.floor(shellCorner * 10) / 10;
  return Math.min(
    DESIGNER_CONSTRAINTS.MAX_INTERIOR_FILLET,
    Math.max(DESIGNER_CONSTRAINTS.MIN_INTERIOR_FILLET, stepped)
  );
}

/** Headroom the fillet keeps between itself and the top of the walls it climbs. */
export const INTERIOR_FILLET_HEADROOM_MM = 0.5;

/** Below this a compartment keeps its sharp junctions. */
export const MIN_BUILT_FILLET_MM = 0.3;

/** Flat left between two fillets that would otherwise meet on one face. */
export const INTERIOR_FILLET_FACE_RESERVE_MM = 0.2;

/** The radius a design asks for, or 0 when it has no fillet. */
export function interiorFilletRadiusMm(params: Pick<BinParams, 'interiorFilletMm'>): number {
  const r = params.interiorFilletMm;
  return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : 0;
}

/**
 * Height above the base floor the fillet can climb a wall or divider: its
 * radius, standing on the highest raised compartment floor.
 */
export function interiorFilletRiseMm(
  params: Pick<BinParams, 'interiorFilletMm'> & {
    readonly compartments: Pick<BinParams['compartments'], 'floorRaises'>;
  }
): number {
  const r = interiorFilletRadiusMm(params);
  if (r === 0) return 0;
  const raises = (params.compartments.floorRaises ?? []).filter(
    (raise): raise is number => typeof raise === 'number' && Number.isFinite(raise) && raise > 0
  );
  return r + Math.max(0, ...raises);
}

/**
 * Width a rounded vertical corner takes along each face meeting it: never less
 * than the shell's own corner arc, which the fillet matches.
 */
export function interiorFilletCornerMm(
  params: Pick<BinParams, 'interiorFilletMm' | 'wallThickness'>
): number {
  const r = interiorFilletRadiusMm(params);
  if (r === 0) return 0;
  return Math.max(r, GRIDFINITY.BOX_CORNER_RADIUS - params.wallThickness);
}

type CavityParams = Pick<
  BinParams,
  | 'width'
  | 'depth'
  | 'height'
  | 'heightUnitMm'
  | 'gridUnitMm'
  | 'gridUnitMmY'
  | 'wallThickness'
  | 'cellMask'
  | 'compartments'
>;

/**
 * Each cavity's narrowest straight run of cells, in mm, keyed by compartment
 * id: the span a fillet cannot grow past half of. A merged L is as narrow as
 * its thinner arm, not its bounding box. A custom shape is one cavity, keyed by
 * its compartment id, measured across the mask's own cells.
 *
 * `cavity` is the worker's own cavity size, when the caller has it: overhang
 * and pull-tab insets move it off the nominal one these params give. A shifted
 * divider counts as moved into the compartment, so a span is never too large;
 * with `dividersMove: 'out'` it counts as moved away, so a span is never too
 * small.
 */
export function narrowestCavitySpansMm(
  params: CavityParams,
  cavity?: { readonly innerW: number; readonly innerD: number },
  dividersMove: 'in' | 'out' = 'in'
): Map<number, number> {
  const pitchX = params.gridUnitMm;
  const pitchY = params.gridUnitMmY ?? params.gridUnitMm;
  const mask = params.cellMask;
  if (isPartialMask(mask)) {
    const cellX = MASK_CELL_SIZE * pitchX;
    const cellY = MASK_CELL_SIZE * pitchY;
    const filled = (c: number, r: number): boolean =>
      c >= 0 && c < mask.cols && r >= 0 && r < mask.rows && mask.cells[r * mask.cols + c] === 1;
    const walls = 2 * params.wallThickness + GRIDFINITY.TOLERANCE;
    let narrowest = Infinity;
    forEachRun(mask.cols, mask.rows, filled, (length, alongX) => {
      narrowest = Math.min(narrowest, length * (alongX ? cellX : cellY) - walls);
    });
    return new Map([[params.compartments.cells[0] ?? 0, narrowest]]);
  }

  const { cols, rows, cells, thickness } = params.compartments;
  const innerW =
    cavity?.innerW ?? params.width * pitchX - GRIDFINITY.TOLERANCE - 2 * params.wallThickness;
  const innerD =
    cavity?.innerD ?? params.depth * pitchY - GRIDFINITY.TOLERANCE - 2 * params.wallThickness;
  const cellW = innerW / cols;
  const cellD = innerD / rows;
  const at = (c: number, r: number): number =>
    c < 0 || c >= cols || r < 0 || r >= rows ? -1 : cells[r * cols + c];
  const out = new Map<number, number>();
  for (const id of new Set(cells)) {
    const shifted = overrideNarrowingMm(params, id, at);
    const sign = dividersMove === 'in' ? -1 : 1;
    let narrowest = Infinity;
    forEachRun(
      cols,
      rows,
      (c, r) => at(c, r) === id,
      (length, alongX, start) => {
        const end = start + length - 1;
        const count = alongX ? cols : rows;
        const dividers = ((start > 0 ? 1 : 0) + (end < count - 1 ? 1 : 0)) * (thickness / 2);
        const span = length * (alongX ? cellW : cellD) - dividers;
        narrowest = Math.min(narrowest, span + sign * (alongX ? shifted.x : shifted.y));
      }
    );
    out.set(id, narrowest);
  }
  return out;
}

/**
 * How far shifted or leaning dividers can narrow compartment `id` along each
 * axis: every divider beside it by its larger endpoint shift plus a full bin
 * height's worth of its lean, summed over the dividers across that axis.
 */
function overrideNarrowingMm(
  params: Pick<BinParams, 'height' | 'heightUnitMm' | 'compartments'>,
  id: number,
  at: (c: number, r: number) => number
): { readonly x: number; readonly y: number } {
  const { cols, rows } = params.compartments;
  const height = params.height * params.heightUnitMm;
  let x = 0;
  let y = 0;
  for (const o of params.compartments.dividerOverrides ?? []) {
    if (o.compartmentA !== id && o.compartmentB !== id) continue;
    const other = o.compartmentA === id ? o.compartmentB : o.compartmentA;
    const lean = o.rakeDeg ? Math.abs(Math.tan((o.rakeDeg * Math.PI) / 180)) * height : 0;
    const shift = Math.max(Math.abs(o.offsetStart), Math.abs(o.offsetEnd)) + lean;
    let acrossX = false;
    let acrossY = false;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (at(c, r) !== id) continue;
        if (at(c - 1, r) === other || at(c + 1, r) === other) acrossX = true;
        if (at(c, r - 1) === other || at(c, r + 1) === other) acrossY = true;
      }
    }
    if (acrossX) x += shift;
    if (acrossY) y += shift;
  }
  return { x, y };
}

/** Every maximal run of cells passing `inside`, along rows then along columns. */
function forEachRun(
  cols: number,
  rows: number,
  inside: (c: number, r: number) => boolean,
  visit: (length: number, alongX: boolean, start: number) => void
): void {
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!inside(c, r) || inside(c - 1, r)) continue;
      let length = 0;
      while (inside(c + length, r)) length++;
      visit(length, true, c);
    }
  }
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (!inside(c, r) || inside(c, r - 1)) continue;
      let length = 0;
      while (inside(c, r + length)) length++;
      visit(length, false, r);
    }
  }
}
