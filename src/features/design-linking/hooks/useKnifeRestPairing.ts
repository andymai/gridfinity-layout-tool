/**
 * Keeps knife-block pairs whole: every layout bin linked to a design whose
 * registry entry carries a companion handle rest gets a paired `rest` bin
 * beside it, and a rest bin whose design lost its companion is removed.
 *
 * A reconciler rather than per-flow wiring, so URL placement, manual linking,
 * community imports and design re-saves all converge on the same invariant.
 * Creation and removal each run once per (layout, bin, design) per session: if the user
 * undoes one, or deletes the rest alone, we respect that rather than fighting
 * the undo stack.
 */

import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { batch } from '@/core/cqrs';
import { isOk } from '@/core/result';
import { useMutations } from '@/shared/contexts';
import { STAGING_ID } from '@/core/constants';
import {
  effectiveGridUnitMmY,
  gridUnits,
  heightUnits,
  type Bin,
  type DesignId,
  type GridUnits,
} from '@/core/types';
import { pairPartner } from '@/shared/utils/binPairs';
import {
  loadRegistry,
  subscribeToRegistry,
  useCustomBins,
  type CustomBinRef,
} from '@/features/bin-designer';
import { generateUUID } from '@/shared/utils/uuid';

type RestMeta = NonNullable<CustomBinRef['knifeRest']>;

/** Rest footprint in layout grid units, oriented for its side. */
function restFootprint(meta: RestMeta): { w: number; d: number } {
  return meta.side === 'left' || meta.side === 'right'
    ? { w: meta.alongU, d: meta.crossU }
    : { w: meta.crossU, d: meta.alongU };
}

/** Preferred rest position beside the block, gap included (may be off-grid). */
function restPosition(
  block: Bin,
  meta: RestMeta,
  gapU: number,
  rest: { w: number; d: number }
): { x: number; y: number } {
  switch (meta.side) {
    case 'right':
      return { x: block.x + block.width + gapU, y: block.y };
    case 'left':
      return { x: block.x - gapU - rest.w, y: block.y };
    case 'back':
      return { x: block.x, y: block.y + block.depth + gapU };
    case 'front':
      return { x: block.x, y: block.y - gapU - rest.d };
  }
}

// Outside the component, as the undo history also outlives a visit to the
// designer. A copy of a layout keeps its bin ids, so each key names the layout.
const settled = new Map<DesignId, Set<string>>();

function settle(design: DesignId, key: string): boolean {
  const keys = settled.get(design) ?? new Set();
  if (keys.has(key)) return false;
  settled.set(design, keys.add(key));
  return true;
}

let withRest: ReadonlySet<DesignId> = new Set();
let watching = false;

/** A rest that a design gains or loses is a new change, whatever the user undid before. */
function noteRests(registry: readonly CustomBinRef[]): void {
  const before = withRest;
  withRest = new Set(registry.flatMap((ref) => (ref.knifeRest === undefined ? [] : [ref.id])));
  for (const design of settled.keys()) {
    if (before.has(design) !== withRest.has(design)) settled.delete(design);
  }
}

export function useKnifeRestPairing(): void {
  const registry = useCustomBins();
  const bins = useLayoutStore((state) => state.layout.bins);
  const { addBin, updateBin, deleteBin } = useMutations();

  useEffect(() => {
    // For the whole session, as one visit to the designer can take a rest away
    // and bring it back. The call catches a save from another tab, which does
    // not reach the subscribers.
    if (!watching) subscribeToRegistry(() => noteRests(loadRegistry()));
    watching = true;
    noteRests(registry);

    const { layout, activeLayoutId } = useLayoutStore.getState();
    const byDesign = new Map(registry.map((ref) => [ref.id, ref]));

    for (const bin of layout.bins) {
      if (bin.linkedDesignId === undefined) continue;
      const meta = byDesign.get(bin.linkedDesignId)?.knifeRest;
      const key = `${activeLayoutId ?? ''}:${bin.id}`;

      if (bin.pairRole === 'rest') {
        // A rest whose design no longer has a companion is stale geometry.
        const isStale = meta === undefined && byDesign.has(bin.linkedDesignId);
        if (!isStale || !settle(bin.linkedDesignId, key)) continue;
        const block = pairPartner(bin, layout.bins);
        batch(() => {
          deleteBin(bin.id);
          if (block) updateBin(block.id, { pairId: null, pairRole: null });
        });
        continue;
      }

      if (meta === undefined || bin.pairId !== undefined) continue;
      if (!settle(bin.linkedDesignId, key)) continue;

      const rest = restFootprint(meta);
      const pitchMm =
        meta.side === 'left' || meta.side === 'right'
          ? layout.gridUnitMm
          : effectiveGridUnitMmY(layout);
      const gapU = Math.max(0, Math.round((meta.gapMm / pitchMm) * 2) / 2);
      const at = restPosition(bin, meta, gapU, rest);
      const pairId = generateUUID();
      batch(() => {
        const base = {
          width: gridUnits(rest.w),
          depth: gridUnits(rest.d),
          height: heightUnits(meta.heightU),
          category: bin.category,
          label: '',
          notes: '',
          linkedDesignId: bin.linkedDesignId,
          pairId,
          pairRole: 'rest' as const,
        };
        const placed =
          bin.layerId !== STAGING_ID && at.x >= 0 && at.y >= 0
            ? addBin({
                ...base,
                layerId: bin.layerId,
                x: at.x as GridUnits,
                y: at.y as GridUnits,
              })
            : undefined;
        const landed =
          placed !== undefined && isOk(placed)
            ? placed
            : addBin({ ...base, layerId: STAGING_ID, x: gridUnits(0), y: gridUnits(0) });
        if (isOk(landed)) {
          updateBin(bin.id, { pairId, pairRole: 'block' });
        }
      });
    }
  }, [bins, registry, addBin, updateBin, deleteBin]);
}
