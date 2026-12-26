import type { Bin, BinId, LayerId, Layout, ValidationResult } from '@/core/types';
import { binId, gridUnits } from '@/core/types';
import { pairPartner } from './binPairs';
import { generateUUID } from './uuid';
import { canPlaceBin } from './validation';

export type BinCopyFields = Omit<Bin, 'id' | 'locked' | 'printed' | 'pairId' | 'pairRole'>;

export type CopyPlacement =
  | { readonly valid: true; readonly copies: readonly Omit<Bin, 'id'>[] }
  | Extract<ValidationResult, { valid: false }>;

/**
 * What a copy of a bin keeps. The size lock marks one placement as settled, so
 * it stays behind. So does the pairing: copying one half must not make a third
 * member of the pair. A handle rest also loses its design, because a linked bin
 * with no role reads as the knife block.
 */
export function binCopyFields(source: Bin): BinCopyFields {
  const {
    id: _id,
    locked: _locked,
    printed: _printed,
    pairId: _pairId,
    pairRole,
    ...fields
  } = source;
  if (pairRole !== 'rest') return fields;
  const { linkedDesignId: _design, ...plain } = fields;
  return plain;
}

/**
 * Copies of bins that go down together, as a drag places them. Both halves of a
 * pair make a new pair. A copy drops an explicit overhang, as a move does: it
 * is only right where it was computed.
 */
export function copiesTogether(bins: readonly Bin[]): Omit<Bin, 'id'>[] {
  const pairIds = new Map<string, string>();
  return bins.map((bin) => {
    const { overhang: _overhang, ...fields } = binCopyFields(bin);
    if (bin.pairId === undefined || !pairPartner(bin, bins)) return fields;
    const pairId = pairIds.get(bin.pairId) ?? generateUUID();
    pairIds.set(bin.pairId, pairId);
    return { ...fields, linkedDesignId: bin.linkedDesignId, pairId, pairRole: bin.pairRole };
  });
}

/**
 * {@link copiesTogether}, moved by a shift onto a layer, or why one of them does
 * not fit there beside the bins and the other copies: a copy can stand on cells
 * that its original did not.
 */
export function placeCopies(
  bins: readonly Bin[],
  dx: number,
  dy: number,
  layerId: LayerId,
  layout: Layout
): CopyPlacement {
  const copies = copiesTogether(bins).map((copy) => ({
    ...copy,
    layerId,
    x: gridUnits(copy.x + dx),
    y: gridUnits(copy.y + dy),
  }));
  let current = layout;
  for (const [at, copy] of copies.entries()) {
    const placed = canPlaceBin(copy, layerId, current);
    if (!placed.valid) return placed;
    current = { ...current, bins: [...current.bins, { ...copy, id: binId(`copy-${at}`) }] };
  }
  return { valid: true, copies };
}

/**
 * The bins to duplicate for a selection. A copied knife block gets a rest of its
 * own, so a rest stands for its block.
 */
export function copySources(ids: readonly BinId[], bins: readonly Bin[]): BinId[] {
  const byId = new Map(bins.map((bin) => [bin.id, bin]));
  return [
    ...new Set(
      ids.map((id) => {
        const bin = byId.get(id);
        return (bin?.pairRole === 'rest' && pairPartner(bin, bins)?.id) || id;
      })
    ),
  ];
}
