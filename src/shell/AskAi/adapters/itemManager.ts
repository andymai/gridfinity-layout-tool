import { computeDisplacedBins } from '@/core/cqrs/v2/domain/drawer/displacement';
import { err, isErr, isOk, ok } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { baseplateDesignId, designId, effectiveGridUnitMmY } from '@/core/types';
import { otherItemOf } from '@/agent/changes/designSummary';
import type { ItemManager } from '@/features/ask-ai/adapter';
import {
  deleteDesign as deletePlate,
  duplicateDesign as duplicateBaseplate,
  loadDesign as loadPlate,
  updateDesignParams,
} from '@/features/baseplate/storage/BaseplateStorage';
import { loadRegistry, upsertRegistryEntry } from '@/features/baseplate/store/baseplateRegistry';
import { findDesignUsers } from '@/features/baseplate/utils/designUsers';
import { selectBaseplate } from '@/features/baseplate/utils/selectBaseplate';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { useDesignerStore } from '@/features/bin-designer';
import { copyDesignToRestore, restoreDesign } from '@/features/bin-designer/storage/deletedDesign';
import {
  deleteDesign,
  duplicateDesign,
  listDesigns,
  loadDesign,
} from '@/features/bin-designer/storage/DesignerStorage';
import {
  registerDesign,
  removeRegistryEntry,
} from '@/features/bin-designer/store/customBinRegistry';
import type { SavedDesign } from '@/features/bin-designer/types';
import { isBaseplatePath } from '@/shared/hooks/useBaseplateRouting';
import {
  buildDesignerUrl,
  dispatchSyntheticPopstate,
  isDesignerPath,
} from '@/shared/hooks/useDesignerRouting';

const OPEN_WAIT_MS = 10_000;
const OPEN_CHECK_MS = 50;

const askedDesign = (): string | null => new URLSearchParams(window.location.search).get('id');

/**
 * Whether the designer page got to the design. The page reads it after the
 * address changes, and it puts the address back when the read fails.
 */
async function designerHolds(id: string): Promise<boolean> {
  const until = Date.now() + OPEN_WAIT_MS;
  while (isDesignerPath() && askedDesign() === id) {
    if (useDesignerStore.getState().currentDesignId === id) return true;
    if (Date.now() >= until) return false;
    await new Promise((resolve) => {
      setTimeout(resolve, OPEN_CHECK_MS);
    });
  }
  return false;
}

function holdsDraft(): boolean {
  const { currentDesignId, history } = useDesignerStore.getState();
  return currentDesignId === null && history.past.length > 0;
}

/** Tells whether the reader is still where they were at this call. */
function watchPlace(): () => boolean {
  const { pathname } = window.location;
  const asked = askedDesign();
  const { designSession } = useDesignerStore.getState();
  return () => {
    const now = useDesignerStore.getState();
    // The first save of a design gives it an id, which the address then takes.
    const address = askedDesign() === asked || askedDesign() === now.currentDesignId;
    return window.location.pathname === pathname && now.designSession === designSession && address;
  };
}

function sizeOf({ kind, params, envelope, structure }: SavedDesign): string | null {
  if (kind === undefined || kind === 'bin') {
    return params === undefined ? null : [params.width, params.depth, params.height].join('×');
  }
  const item = otherItemOf(kind, envelope, structure);
  if (item === undefined) return null;
  const { width, depth, height } = item;
  return [width, depth, ...(height === undefined ? [] : [height])].join('×');
}

export const itemManager: ItemManager = {
  baseplates: () => loadRegistry().map(({ id, name }) => ({ id, name })),
  baseplateUse: async (id) => {
    const [plate, users] = await Promise.all([
      loadPlate(baseplateDesignId(id)),
      findDesignUsers(id),
    ]);
    if (isErr(plate)) return null;
    const { activeLayoutId, layout } = useLayoutStore.getState();
    // The same rule as layout.setActiveBaseplate, which moves them.
    const stashed =
      layout.drawer.outline === undefined
        ? []
        : computeDisplacedBins(
            layout.bins,
            layout.drawer,
            plate.value.params,
            layout.gridUnitMm,
            effectiveGridUnitMmY(layout)
          );
    return {
      shared: users.some((user) => user.id !== activeLayoutId),
      stashed: stashed.length,
    };
  },
  settleDesign: async () => {
    if (!(await settleDesignSaves())) return 'unsaved';
    return holdsDraft() ? 'draft' : 'settled';
  },
  duplicateDesign: async (id, name, signal) => {
    if (!(await settleDesignSaves()) || signal?.aborted === true) return ok(null);
    const copy = await duplicateDesign(designId(id), name);
    return isErr(copy) ? copy : ok({ id: copy.value.id, name: copy.value.name });
  },
  duplicateBaseplate: async (id, name) => {
    const { activeBaseplateId, baseplateParams } = useLayoutStore.getState().layout;
    // The page saves an edit of the plate in use after a delay, so the copy takes the live settings.
    const live = activeBaseplateId === id ? baseplateParams : undefined;
    const copy = await duplicateBaseplate(baseplateDesignId(id), { name, params: live });
    if (isErr(copy)) return copy;
    const { id: copyId, updatedAt } = copy.value;
    const listed = upsertRegistryEntry({ id: copyId, name: copy.value.name, updatedAt });
    if (isErr(listed)) {
      // No list shows a baseplate that the registry lacks, so the copy goes too.
      await deletePlate(copyId);
      return listed;
    }
    return ok({ id: copyId, name: copy.value.name });
  },
  openDesign: async (id, signal) => {
    const stays = watchPlace();
    if (!(await settleDesignSaves())) return ok('unsaved');
    const saved = await loadDesign(designId(id));
    if (!isOk(saved)) return err(saved.error);
    if (signal?.aborted === true) return ok('stopped');
    if (!stays()) return ok('left');
    if (holdsDraft()) return ok('draft');
    window.history.pushState({ designId: id }, '', buildDesignerUrl(id));
    dispatchSyntheticPopstate();
    return ok((await designerHolds(id)) ? 'open' : 'left');
  },
  heldDesign: () => useDesignerStore.getState().currentDesignId,
  deletableDesigns: async () => {
    const designs = await listDesigns();
    if (isErr(designs)) return designs;
    return ok(
      designs.value.map((design) => ({
        id: design.id,
        name: design.name,
        size: sizeOf(design),
        modified: Date.parse(design.updatedAt),
        variantOf: design.variantOf ?? null,
      }))
    );
  },
  deleteDesign: async (id, modified) => {
    const copy = await copyDesignToRestore(designId(id));
    if (isErr(copy)) return copy;
    if (Date.parse(copy.value.design.updatedAt) !== modified) return ok(null);
    if (useDesignerStore.getState().currentDesignId === id) return ok(null);
    const deleted = await deleteDesign(designId(id));
    if (isErr(deleted)) return deleted;
    removeRegistryEntry(designId(id));
    return ok(async () => {
      const back = await restoreDesign(copy.value);
      if (isOk(back)) registerDesign(back.value);
      return back;
    });
  },
  chooseBaseplate: async (id, mutations, stays) => {
    const { activeLayoutId, layout } = useLayoutStore.getState();
    const { activeBaseplateId: usedNow, baseplateParams } = layout;
    // Only this page has edits of the plate that its autosave still holds.
    if (isBaseplatePath() && usedNow && baseplateParams) {
      const kept = await updateDesignParams(usedNow, baseplateParams);
      if (isErr(kept) && kept.error.code !== 'STORAGE_NOT_FOUND') return ok('unsaved');
    }
    const chosen = await selectBaseplate(baseplateDesignId(id), mutations, stays);
    if (isErr(chosen)) return chosen;
    const { id: usedId, name } = chosen.value;
    const after = useLayoutStore.getState();
    const used =
      after.activeLayoutId === activeLayoutId && after.layout.activeBaseplateId === usedId;
    return ok(used ? { id: usedId, name } : null);
  },
};
