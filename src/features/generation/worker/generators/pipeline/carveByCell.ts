import {
  compound,
  cutAllBisect,
  getBounds,
  getFaces,
  getSolids,
  measureVolume,
  translate,
  unwrap,
} from 'brepjs';
import type { Bounds3D, Shape3D, ValidSolid } from 'brepjs';
import type { BooleanOpts } from '@/features/generation/worker/generators/meshUtils';
import type { DeferredCut } from '@/features/generation/worker/generators/pipeline/types';
import { quantize } from '@/features/generation/worker/generators/cacheKeyUtils';
import { copyFaceOrigins } from '@/features/generation/worker/generators/pipeline/collectOrigins';
import { fusePlugs, isOver } from '@/features/generation/worker/generators/pipeline/floorPlugs';

function boundsTouch(a: Bounds3D, b: Bounds3D): boolean {
  return (
    a.xMin <= b.xMax &&
    b.xMin <= a.xMax &&
    a.yMin <= b.yMax &&
    b.yMin <= a.yMax &&
    a.zMin <= b.zMax &&
    b.zMin <= a.zMax
  );
}

/**
 * Equal for two cells that the cuts turn into the same shape: the volume and the
 * bounds of every face, and the key and place of every cut, all measured from
 * the cell's own corner. Null when a cut has no key to compare. `held` are the
 * cuts whose plug the cell carries.
 */
function carveKind(
  cell: Shape3D,
  at: Bounds3D,
  over: readonly DeferredCut[],
  held: readonly DeferredCut[]
): string | null {
  const cuts: string[] = [];
  for (const cut of over) {
    if (cut.localKey === null) return null;
    const place = `${quantize(cut.x - at.xMin)},${quantize(cut.y - at.yMin)}`;
    cuts.push(`${cut.localKey}@${place}${held.includes(cut) ? '+plug' : ''}`);
  }
  const faces = getFaces(cell).map((face) => {
    const b = getBounds(face);
    return [
      b.xMin - at.xMin,
      b.xMax - at.xMin,
      b.yMin - at.yMin,
      b.yMax - at.yMin,
      b.zMin - at.zMin,
      b.zMax - at.zMin,
    ]
      .map(quantize)
      .join(':');
  });
  const volume = quantize(unwrap(measureVolume(cell)));
  return JSON.stringify([volume, faces.sort(), cuts.sort()]);
}

/**
 * Cuts each solid of `socket` with only the tools whose bounds touch it, and
 * gathers the results into a compound. A cut distributes over the cells' union,
 * so this is the whole cut, but each boolean sees one cell and its own holes
 * instead of every hole in the floor. Cells of one kind are cut once and copied.
 *
 * The plug of a cut goes onto the cell below it first. Then the body has no floor
 * there, so this throws if a plug finds no cell or misses one of its holes.
 */
export function carveByCell(
  socket: Shape3D,
  cuts: readonly DeferredCut[],
  opts: BooleanOpts
): { shape: Shape3D; complete: boolean } {
  const solids = getSolids(socket);
  const cells = solids.length < 2 ? [socket] : solids;
  const cutBounds = cuts.map((c) => getBounds(c.tool));
  const kinds = new Map<string, { shape: Shape3D; at: Bounds3D }>();
  const parts: Shape3D[] = [];
  const scratch: Shape3D[] = [];
  const carried: DeferredCut[] = [];
  let complete = true;
  try {
    for (const cell of cells) {
      const at = getBounds(cell);
      const over = cuts.filter((_, i) => boundsTouch(at, cutBounds[i]));
      if (over.length === 0) {
        parts.push(cell);
        continue;
      }
      const held = over.filter((c) => c.plug && isOver(at, c.plug));
      carried.push(...held);
      const kind = cells.length > 1 ? carveKind(cell, at, over, held) : null;
      const twin = kind === null ? undefined : kinds.get(kind);
      let shape: Shape3D;
      if (twin) {
        const { at: from } = twin;
        shape = translate(twin.shape, [
          at.xMin - from.xMin,
          at.yMin - from.yMin,
          at.zMin - from.zMin,
        ]);
      } else {
        // A cell is a borrowed sub-shape with no origins of its own; give it
        // the socket's so the cut carries them onto the carved faces.
        if (cell !== socket) copyFaceOrigins(cell, [socket]);
        const plugs = held.flatMap((c) => c.plug ?? []);
        const base = fusePlugs(cell, plugs, scratch, opts);
        const tools = over.map((c) => c.tool);
        const cut = unwrap(cutAllBisect(base as ValidSolid, tools as ValidSolid[], opts));
        shape = cut.shape;
        if (cut.telemetry.failedInputs.length > 0) complete = false;
        else if (kind !== null) kinds.set(kind, { shape, at });
      }
      if (shape !== cell) scratch.push(shape);
      parts.push(shape);
    }
    const plugged = cuts.filter((c) => c.plug);
    const isCarried = plugged.every((c) => carried.filter((d) => d === c).length === 1);
    if (!isCarried || (plugged.length > 0 && !complete)) {
      throw new Error('the socket cannot carry the floor of each window');
    }
    if (cells.length === 1) {
      const [shape] = parts;
      if (scratch.includes(shape)) scratch.splice(scratch.indexOf(shape), 1);
      return { shape, complete };
    }
    const whole = compound(parts);
    copyFaceOrigins(whole, [...scratch, socket]);
    return { shape: whole, complete };
  } finally {
    // The compound holds its own references to the carved solids.
    for (const s of scratch) s.delete();
  }
}
