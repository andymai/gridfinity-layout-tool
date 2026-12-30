import { STAGING_ID } from '@/core/constants';
import { batch } from '@/core/cqrs';
import { isOk } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import type { Bin, Layout } from '@/core/types';
import { designId as toDesignId } from '@/core/types';
import type { DesignPlan } from '@/features/ask-ai/utils/designCalls';
import type { BinParams } from '@/features/bin-designer/types';
import {
  loadRegistry,
  registerDesign,
  registryHeightFields,
  registrySlantFields,
} from '@/features/bin-designer/store/customBinRegistry';
import { earlierFootprints } from '@/features/bin-designer/store/earlierFootprints';
import { planSiblingCascade } from '@/features/design-linking/domain/linkingRules';
import { resizeOrder, supportBreaks } from '@/features/design-linking/domain/resizeSupport';
import { acrossTurn, createBinSyncUpdate } from '@/features/design-linking/domain/syncOperations';
import type { Footprints } from '@/features/design-linking/domain/syncOperations';
import type { Mutations } from '@/shared/contexts';
import { resolveCollabMode } from '@/shared/hooks/useCollabMode';
import type { LinkedSlantFacts } from '@/shared/utils/placedSlant';
import { sameJson } from '@/shared/utils/stableJson';
import { canPlaceBin } from '@/shared/utils/validationPlacement';
import type { Settings } from './designCallShared';

function factsOf(settings: Settings): LinkedSlantFacts {
  const params = settings as unknown as BinParams;
  return {
    ...registrySlantFields(params).slant,
    width: params.width,
    depth: params.depth,
    height: params.height,
    flatBase: registryHeightFields(params).socketless === true,
    fractionalEdgeX: params.fractionalEdgeX,
    fractionalEdgeY: params.fractionalEdgeY,
  };
}

export const sizeOf = (params: Settings) => ({
  width: Number(params.width),
  depth: Number(params.depth),
  height: Number(params.height),
});

type Size = ReturnType<typeof sizeOf>;

/** What a linked bin gets when its design goes from `before` to `size`. A turned bin stays turned. */
const updateOf = (bin: Bin, size: Size, before: Footprints) =>
  createBinSyncUpdate(acrossTurn(size, bin, before));

function placementPlan(syncable: readonly Bin[], size: Size, layout: Layout, before: Footprints) {
  let bins = layout.bins;
  const resize: Bin[] = [];
  const unlink: Bin[] = [];
  for (const bin of resizeOrder(syncable, size, layout, before)) {
    const { overhang: _dropped, ...moved } = { ...bin, ...updateOf(bin, size, before) };
    const rect = { x: moved.x, y: moved.y, width: moved.width, depth: moved.depth };
    const fits =
      bin.layerId === STAGING_ID ||
      canPlaceBin({ ...rect, height: moved.height }, bin.layerId, { ...layout, bins }, bin.id)
        .valid;
    if (!fits) {
      unlink.push(bin);
      continue;
    }
    resize.push(bin);
    bins = bins.map((other) => (other.id === bin.id ? moved : other));
  }
  return { resize, unlink, layout: { ...layout, bins } };
}

// Not getCollabMode: a second importer keeps it in the startup chunk.
function sharedLive(): boolean {
  const { activeLayoutId, entries } = useLibraryStore.getState().library;
  const active = entries.find((entry) => entry.id === activeLayoutId);
  return resolveCollabMode(useSharedPreviewStore.getState().sharedPreview, active?.cloudShare)
    .isCollaborative;
}

/**
 * What a change does to the placed bins that link to the design: those that
 * resize, those that stay size-locked, and those that unlink because their new
 * size does not fit where they stand.
 */
export function linkedPlan(
  id: string | null,
  before: Settings,
  after: Settings,
  variantBins: number
) {
  // A save of the design rewrites its variants whatever the change, so their bins always count.
  const plan: DesignPlan = { resize: 0, locked: 0, unlink: 0, variantBins, collab: false };
  const size = sizeOf(after);
  const was = sizeOf(before);
  if (id === null || sameJson(size, was)) return { plan, resize: [], unlink: [] };
  const { layout } = useLayoutStore.getState();
  const linked = layout.bins.filter((bin) => bin.linkedDesignId === id);
  const footprints = [was, ...earlierFootprints(id)];
  const cascade = planSiblingCascade(linked, size, layout, footprints);
  const placed = placementPlan(cascade.syncable, size, layout, footprints);
  // Each support reads the design, so the changed design's facts after the
  // resize are compared with the saved facts before it.
  const facts = factsOf(after);
  const broken = supportBreaks(layout, placed.layout, toDesignId(id), (saved) =>
    saved === undefined ? undefined : facts
  );
  const resize = placed.resize.filter((bin) => !broken.has(bin.id));
  const unlink = [...placed.unlink, ...placed.resize.filter((bin) => broken.has(bin.id))];
  return {
    plan: {
      ...plan,
      resize: resize.length,
      locked: cascade.locked.length,
      unlink: unlink.length,
      variantBins,
      collab: sharedLive(),
    },
    resize,
    unlink,
  };
}

export const samePlan = (a: DesignPlan, b: DesignPlan): boolean =>
  a.resize === b.resize && a.locked === b.locked && a.unlink === b.unlink && a.collab === b.collab;

/**
 * The registry entry of a design, from its applied settings, as the autosave
 * writes it a second later, so the layout reads the new facts at once.
 */
export function refreshRegistry(id: string, settings: Settings): void {
  const ref = loadRegistry().find((entry) => entry.id === id);
  if (ref === undefined) return;
  const { name, updatedAt } = ref;
  registerDesign({ id: ref.id, name, updatedAt, params: settings as unknown as BinParams });
}

export function resizeLinked(
  mutations: Mutations,
  size: Size,
  before: Footprints,
  resize: readonly Bin[],
  unlink: readonly Bin[]
): { resized: number; unlinked: number } {
  let resized = 0;
  let unlinked = 0;
  const unlinkBin = (bin: Bin): void => {
    if (isOk(mutations.updateBin(bin.id, { linkedDesignId: null }))) unlinked += 1;
  };
  batch(() => {
    for (const bin of resize) {
      // A bin that the layout refuses at its new size does not keep a link to a size it lacks.
      if (isOk(mutations.updateBin(bin.id, updateOf(bin, size, before)))) resized += 1;
      else unlinkBin(bin);
    }
    for (const bin of unlink) unlinkBin(bin);
  });
  return { resized, unlinked };
}
