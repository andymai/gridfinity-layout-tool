import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { saveDesign, setActiveDesignId } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { buildDesignerUrl, dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';
import { trackEvent } from '@/shared/analytics/posthog';
import { decodeDesignLink } from '@/shared/plan/designLink';
import type {
  DesignExportFormat,
  DesignLinkFrom,
  DesignLinkNotLoaded,
} from '@/shared/plan/designLink';
import type { BinParams } from '../types';
import { designerReady } from '@/features/bin-designer/utils/designerReady';
import { parseDesignJSON } from './designJson';
import { fetchDesignerShare } from './designerShare';
import { linkedParams } from './linkedParams';
import { toStorable } from './storableParams';

const NAME_MAX_CHARS = 64;

interface NewDesign {
  readonly name: string;
  readonly params: BinParams;
}

function linkedDesign(json: string, t: TFunction): NewDesign | null {
  try {
    const { design } = parseDesignJSON(json, t);
    const params = design ? linkedParams(design.params) : null;
    return design && params ? { name: design.name, params } : null;
  } catch {
    // The migration can throw on a value whose kind the structure check does not see.
    return null;
  }
}

function toast(message: string, type: 'success' | 'error'): void {
  useToastStore.getState().addToast({ message, type, duration: type === 'error' ? 4000 : 3000 });
}

/**
 * Opens a design from an address as a new saved design. The design that was
 * open stays as it is, with its last edit. The link leaves the address either
 * way, so a reload does not make the design a second time. When `isCurrent`
 * turns false, the designer closed or the person went to another design or
 * link, so the rest of the work changes neither the editor nor the address.
 * Resolves true when the design is open.
 */
async function openAsNewDesign(
  design: NewDesign | null,
  messages: { readonly refused: string; readonly opened: (name: string) => string },
  t: TFunction,
  isCurrent: () => boolean
): Promise<boolean> {
  const leave = (id: string | null): void => {
    window.history.replaceState({ designId: id }, '', buildDesignerUrl(id));
    dispatchSyntheticPopstate();
  };
  await designerReady();
  if (!isCurrent()) return false;
  const open = useDesignerStore.getState().currentDesignId;
  if (design === null) {
    leave(open);
    toast(messages.refused, 'error');
    return false;
  }
  const settled = await settleDesignSaves();
  if (!isCurrent()) return false;
  if (!settled) {
    leave(open);
    toast(t('header.saveFailed'), 'error');
    return false;
  }
  // The link leaves before the save starts. A designer that closes during the
  // save then has no link left in its address to save a second time.
  leave(open);
  const saved = await saveDesign({
    name: design.name.trim().slice(0, NAME_MAX_CHARS) || 'Untitled Bin',
    params: design.params,
    thumbnail: null,
    exportFileNameConfig: null,
  });
  if (!isCurrent()) return false;
  if (!isOk(saved)) {
    toast(t('header.saveFailed'), 'error');
    return false;
  }
  setActiveDesignId(saved.value.id);
  useDesignerStore.getState().loadDesign(saved.value);
  leave(saved.value.id);
  toast(messages.opened(saved.value.name), 'success');
  return true;
}

/**
 * Opens the design in a `#design=` link, with the checks of a file import.
 * With `exportFormat`, the export dialog opens on that format, and the maker
 * starts the download there.
 */
export async function openDesignLink(
  value: string,
  t: TFunction,
  isCurrent: () => boolean = () => true,
  exportFormat: DesignExportFormat | null = null,
  from: DesignLinkFrom = 'other'
): Promise<Result<void, DesignLinkNotLoaded>> {
  const decoded = await decodeDesignLink(value);
  if (!isOk(decoded) && decoded.error.kind === 'not-loaded') return err(decoded.error);
  const messages = {
    refused: t('binDesigner.invalidDesignFile'),
    opened: (name: string) => t('binDesigner.importDesignSuccess', { name }),
  };
  const design = isOk(decoded) ? linkedDesign(decoded.value, t) : null;
  const opened = await openAsNewDesign(design, messages, t, isCurrent);
  if (opened) trackEvent('design_link_opened', { from });
  if (opened && exportFormat !== null) {
    const designer = useDesignerStore.getState();
    designer.setExportFileNameConfig({ ...designer.exportFileNameConfig, format: exportFormat });
    designer.setExportDialogOpen(true);
  }
  return ok(undefined);
}

/** Opens the design that a `?share=` address names. */
export async function openSharedDesign(
  shareId: string,
  t: TFunction,
  isCurrent: () => boolean
): Promise<void> {
  const shared = await fetchDesignerShare(shareId);
  const design = isOk(shared) ? toStorable(shared.value) : null;
  const messages = {
    refused: t('binDesigner.toast.sharedDesignLoadFailed'),
    opened: () => t('binDesigner.toast.sharedDesignLoaded'),
  };
  await openAsNewDesign(design && { ...design, name: '' }, messages, t, isCurrent);
}
