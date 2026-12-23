import { err, isErr, isOk, ok } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { baseplateDesignId, designId } from '@/core/types';
import type { ItemManager } from '@/features/ask-ai/adapter';
import { duplicateDesign as duplicateBaseplate } from '@/features/baseplate/storage/BaseplateStorage';
import { loadRegistry, upsertRegistryEntry } from '@/features/baseplate/store/baseplateRegistry';
import { findDesignUsers } from '@/features/baseplate/utils/designUsers';
import { selectBaseplate } from '@/features/baseplate/utils/selectBaseplate';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { useDesignerStore } from '@/features/bin-designer';
import { duplicateDesign, loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { buildDesignerUrl, dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';

const OPEN_WAIT_MS = 10_000;
const OPEN_CHECK_MS = 50;

/**
 * Whether the designer page got to the design. The page reads it after the
 * address changes, and it puts the address back when the read fails.
 */
async function designerHolds(id: string): Promise<boolean> {
  const until = Date.now() + OPEN_WAIT_MS;
  while (useDesignerStore.getState().currentDesignId !== id) {
    const asked = new URLSearchParams(window.location.search).get('id');
    if (asked !== id || Date.now() >= until) return false;
    await new Promise((resolve) => {
      setTimeout(resolve, OPEN_CHECK_MS);
    });
  }
  return true;
}

export const itemManager: ItemManager = {
  baseplates: () => loadRegistry().map(({ id, name }) => ({ id, name })),
  baseplateShared: async (id) => {
    const { activeLayoutId } = useLayoutStore.getState();
    return (await findDesignUsers(id)).some((user) => user.id !== activeLayoutId);
  },
  duplicateDesign: async (id, name) => {
    if (!(await settleDesignSaves())) return ok(null);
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
    upsertRegistryEntry({ id: copyId, name: copy.value.name, updatedAt });
    return ok({ id: copyId, name: copy.value.name });
  },
  openDesign: async (id) => {
    if (!(await settleDesignSaves())) return ok('unsaved');
    const saved = await loadDesign(designId(id));
    if (!isOk(saved)) return err(saved.error);
    window.history.pushState({ designId: id }, '', buildDesignerUrl(id));
    dispatchSyntheticPopstate();
    return ok((await designerHolds(id)) ? 'open' : 'left');
  },
  chooseBaseplate: async (id, mutations) => {
    const chosen = await selectBaseplate(baseplateDesignId(id), mutations);
    if (isErr(chosen)) return chosen;
    const { id: usedId, name } = chosen.value;
    return ok(
      useLayoutStore.getState().layout.activeBaseplateId === usedId ? { id: usedId, name } : null
    );
  },
};
