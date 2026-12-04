import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { saveDesign, setActiveDesignId } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { buildDesignerUrl, dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';
import { decodeDesignLink } from '@/shared/plan/designLink';
import { parseDesignJSON } from './designJson';

const READY_TIMEOUT_MS = 5000;

// The startup load opens the remembered design a moment after the page mounts.
// A link that opened first would have that design load over it.
function designerReady(): Promise<void> {
  if (useDesignerStore.getState().currentDesignId) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const stop = useDesignerStore.subscribe((state) => {
      if (state.currentDesignId) done();
    });
    const timer = setTimeout(done, READY_TIMEOUT_MS);
  });
}

function toast(message: string, type: 'success' | 'error'): void {
  useToastStore.getState().addToast({ message, type, duration: type === 'error' ? 4000 : 3000 });
}

/**
 * Opens the design in a `#design=` link as a new saved design, with the checks
 * of a file import. The design that was open stays as it is. The link leaves
 * the address either way, so a reload does not make the design a second time.
 */
export async function openDesignLink(value: string, t: TFunction): Promise<void> {
  const leave = (id: string | null): void => {
    window.history.replaceState({ designId: id }, '', buildDesignerUrl(id));
    dispatchSyntheticPopstate();
  };
  const decoded = await decodeDesignLink(value);
  const parsed = isOk(decoded) ? parseDesignJSON(decoded.value, t) : null;
  await designerReady();
  const open = useDesignerStore.getState().currentDesignId;
  if (!parsed?.design) {
    leave(open);
    toast(t('binDesigner.invalidDesignFile'), 'error');
    return;
  }
  if (!(await settleDesignSaves())) {
    leave(open);
    toast(t('header.saveFailed'), 'error');
    return;
  }
  const saved = await saveDesign({
    name: parsed.design.name,
    params: parsed.design.params,
    thumbnail: null,
    exportFileNameConfig: null,
  });
  if (!isOk(saved)) {
    leave(open);
    toast(t('header.saveFailed'), 'error');
    return;
  }
  setActiveDesignId(saved.value.id);
  useDesignerStore.getState().loadDesign(saved.value);
  leave(saved.value.id);
  toast(t('binDesigner.importDesignSuccess', { name: saved.value.name }), 'success');
}
