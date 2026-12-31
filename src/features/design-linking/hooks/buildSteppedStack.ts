import { batch } from '@/core/cqrs';
import type { LayoutError, Result, ValidationError } from '@/core/result';
import { isErr, isOk } from '@/core/result';
import { CONSTRAINTS } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import type { Bin, BinId, DesignId, LayerId } from '@/core/types';
import {
  deleteDesign,
  loadDesign,
  loadRegistry,
  registerDesign,
  removeRegistryEntry,
  saveDesign,
  settleDesignSaves,
} from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { lentMargin } from '@/shared/utils/marginLedger';
import { sameJson } from '@/shared/utils/stableJson';
import { freeName } from '../domain/designNames';
import { planSteppedStack, tierBin } from '../domain/steppedStack';
import type { SteppedStackPlan } from '../domain/steppedStack';

export interface BuildStackArgs {
  readonly binId: BinId;
  /** Bins in the finished stack, the placed one included. */
  readonly count: number;
  readonly nameOf: (design: string, tier: number) => string;
  readonly addLayer: () => Result<LayerId, LayoutError>;
  readonly deleteLayer: (id: LayerId) => Result<void, LayoutError>;
  readonly addBin: (bin: Omit<Bin, 'id'>) => Result<BinId, ValidationError | LayoutError>;
}

/**
 * The params that the tiers copy. A bin in the drawer margin lends its reach to
 * its design, and each tier gets its own from the same margin once it stands.
 */
export function stackParams(
  design: Pick<SavedDesign, 'id'> & { readonly params: BinParams }
): BinParams {
  const lent = lentMargin(design.id);
  return lent === null ? design.params : { ...design.params, overhang: lent.previous };
}

function tierName(design: string, tier: number, nameOf: BuildStackArgs['nameOf']): string {
  const over = nameOf(design, tier).length - CONSTRAINTS.NAME_MAX_LENGTH;
  return nameOf(over > 0 ? design.slice(0, -over).trimEnd() : design, tier);
}

/** A second stack from the same bin links to the designs of the first, so both print from one file. */
async function savedTier(name: string, params: BinParams): Promise<DesignId | null> {
  const { width, depth, height } = params;
  for (const ref of loadRegistry()) {
    if (ref.width !== width || ref.depth !== depth || ref.height !== height) continue;
    if (!ref.name.startsWith(name)) continue;
    const stored = await loadDesign(ref.id);
    if (isErr(stored) || !stored.value.params) continue;
    if (sameJson(stackParams({ id: ref.id, params: stored.value.params }), params)) return ref.id;
  }
  return null;
}

async function drop(ids: readonly DesignId[]): Promise<void> {
  for (const id of ids) if (isOk(await deleteDesign(id))) removeRegistryEntry(id);
}

/**
 * Saves a design for each tier and puts the bins on the layers above, as one
 * undo step. Returns the bins that it placed, from the bottom up, or null, with
 * no new design kept, when it placed none: the bin, its design or the drawer no
 * longer allows the stack, or a design could not be stored.
 */
export async function buildSteppedStack({
  binId,
  count,
  nameOf,
  addLayer,
  deleteLayer,
  addBin,
}: BuildStackArgs): Promise<readonly BinId[] | null> {
  const { activeLayoutId } = useLayoutStore.getState();
  const planNow = (
    params: BinParams,
    designId: DesignId,
    designs: readonly DesignId[] = []
  ): { bin: Bin; plan: SteppedStackPlan } | null => {
    const now = useLayoutStore.getState();
    const bin = now.layout.bins.find((b) => b.id === binId);
    if (now.activeLayoutId !== activeLayoutId || bin?.linkedDesignId !== designId) return null;
    const plan = planSteppedStack(bin, params, now.layout, designs);
    return plan && plan.tiers.length >= count - 1 ? { bin, plan } : null;
  };

  const designId = useLayoutStore
    .getState()
    .layout.bins.find((b) => b.id === binId)?.linkedDesignId;
  if (designId === undefined || !(await settleDesignSaves())) return null;
  const stored = await loadDesign(designId);
  if (isErr(stored) || !stored.value.params) return null;
  const { params: designParams, name, exportFileNameConfig, tags } = stored.value;
  const params = stackParams({ id: designId, params: designParams });
  const first = planNow(params, designId);
  if (first === null) return null;

  const made: DesignId[] = [];
  const designs: DesignId[] = [];
  for (const [i, tier] of first.plan.tiers.slice(0, count - 1).entries()) {
    const wanted = tierName(name, i + 2, nameOf);
    const existing = await savedTier(wanted, tier.params);
    if (existing !== null) {
      designs.push(existing);
      continue;
    }
    const taken = new Set(loadRegistry().map((ref) => ref.name));
    const saved = await saveDesign({
      name: freeName(wanted, taken),
      params: tier.params,
      thumbnail: null,
      exportFileNameConfig,
      tags,
    });
    if (isErr(saved)) {
      await drop(made);
      return null;
    }
    made.push(saved.value.id);
    designs.push(saved.value.id);
    if (isErr(registerDesign(saved.value))) {
      await drop(made);
      return null;
    }
  }

  // The layout can change while the designs are stored.
  const last = planNow(params, designId, designs);
  if (last === null) {
    await drop(made);
    return null;
  }
  const { bin, plan } = last;
  const placed: BinId[] = [];
  batch(() => {
    for (const [i, tier] of plan.tiers.slice(0, count - 1).entries()) {
      const { layers } = useLayoutStore.getState().layout;
      const isNew = tier.layerIndex >= layers.length;
      if (isNew && isErr(addLayer())) return;
      const on = useLayoutStore.getState().layout.layers[tier.layerIndex].id;
      const added = addBin(tierBin(bin, tier, plan.side, on, designs[i]));
      if (isErr(added)) {
        if (isNew) deleteLayer(on);
        return;
      }
      placed.push(added.value);
    }
  });
  const used = new Set(designs.slice(0, placed.length));
  await drop(made.filter((id) => !used.has(id)));
  return placed.length === 0 ? null : placed;
}
