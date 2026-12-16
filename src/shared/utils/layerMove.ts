import { STAGING_ID } from '@/core/constants';
import type { Bin, BinId, LayerId, Layout, ValidationReason } from '@/core/types';
import { pairPartner } from './binPairs';
import { landUpdates } from './changeOrder';
import { findBinById } from './entity';
import { canPlaceBin } from './validation';

export interface LayerMovePlan {
  /** Bins that land on the layer where they stand, in the order to move them. */
  readonly moving: readonly Bin[];
  readonly blocked: readonly Bin[];
  /** Why the first blocked bin does not land. */
  readonly reason?: ValidationReason;
}

/**
 * Which bins can go to `layerId` and keep their place. A pair moves whole or
 * not at all, so a partner on the same layer comes along. Stashed bins and bins
 * already on the layer are left out.
 */
export function planLayerMove(
  ids: readonly BinId[],
  layerId: LayerId,
  layout: Layout
): LayerMovePlan {
  const wanted = new Set(ids);
  const candidates = layout.bins.filter((bin) => {
    if (bin.layerId === STAGING_ID || bin.layerId === layerId) return false;
    if (wanted.has(bin.id)) return true;
    const partner = pairPartner(bin, layout.bins);
    return partner !== undefined && wanted.has(partner.id) && partner.layerId === bin.layerId;
  });

  const moving: Bin[] = [];
  const blocked: Bin[] = [];
  let reason: ValidationReason | undefined;
  let current = layout;
  const done = new Set<BinId>();
  for (const bin of candidates) {
    if (done.has(bin.id)) continue;
    const partner = pairPartner(bin, candidates);
    const unit = partner?.layerId === bin.layerId ? [bin, partner] : [bin];
    for (const { id } of unit) done.add(id);
    const outcome = landUpdates(
      unit.map(({ id }) => ({ id, updates: { layerId } })),
      current
    );
    if (outcome.lands) {
      moving.push(...unit);
      current = outcome.layout;
      continue;
    }
    blocked.push(...unit);
    if (reason === undefined) reason = refusal(outcome.refused, layerId, outcome.before);
  }
  return { moving, blocked, reason };
}

function refusal(id: BinId, layerId: LayerId, layout: Layout): ValidationReason | undefined {
  const bin = findBinById(layout, id);
  if (!bin) return undefined;
  const { overhang: _dropped, ...moved } = bin;
  const result = canPlaceBin(moved, layerId, layout, id);
  return result.valid ? undefined : result.reason;
}
