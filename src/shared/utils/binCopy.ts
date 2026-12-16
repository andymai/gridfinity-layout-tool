import type { Bin, BinId } from '@/core/types';
import { pairPartner } from './binPairs';
import { generateUUID } from './uuid';

export type BinCopyFields = Omit<Bin, 'id' | 'locked' | 'pairId' | 'pairRole'>;

/**
 * What a copy of a bin keeps. The size lock marks one placement as settled, so
 * it stays behind. So does the pairing: copying one half must not make a third
 * member of the pair. A handle rest also loses its design, because a linked bin
 * with no role reads as the knife block.
 */
export function binCopyFields(source: Bin): BinCopyFields {
  const { id: _id, locked: _locked, pairId: _pairId, pairRole, ...fields } = source;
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
