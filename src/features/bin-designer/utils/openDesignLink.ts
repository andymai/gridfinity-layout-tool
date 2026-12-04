import { CONSTRAINTS } from '@/core/constants';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';
import { saveDesign, setActiveDesignId } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { buildDesignerUrl, dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';
import { withoutLowProfileBase } from '@/shared/generation/lowProfileBase';
import { isMeshAssetRef } from '@/shared/generation/meshAsset';
import { decodeDesignLink } from '@/shared/plan/designLink';
import type { BinParams } from '../types';
import { parseDesignJSON } from './designJson';
import { validateBinParams } from './validation';

const READY_TIMEOUT_MS = 5000;
const NAME_MAX_CHARS = 64;

const within = (value: number | undefined, min: number, max: number): boolean =>
  value === undefined || (Number.isFinite(value) && value >= min && value <= max);

// A link is input from anyone, and the design it makes is saved and reopens
// on each visit. A file import checks structure only, so a link also takes
// the designer's own ranges: a size that the controls cannot set never saves.
function inDesignerRange(params: BinParams): boolean {
  const { GRID_UNIT_MM_MIN, GRID_UNIT_MM_MAX, HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX } =
    CONSTRAINTS;
  return (
    isOk(validateBinParams(params)) &&
    within(params.gridUnitMm, GRID_UNIT_MM_MIN, GRID_UNIT_MM_MAX) &&
    within(params.gridUnitMmY, GRID_UNIT_MM_MIN, GRID_UNIT_MM_MAX) &&
    within(params.heightUnitMm, HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX)
  );
}

// A link leaves standard feet, as a design file does, and it cannot carry a
// reference into the mesh store of the device that wrote it.
function linkedDesign(json: string, t: TFunction): { name: string; params: BinParams } | null {
  try {
    const { design } = parseDesignJSON(json, t);
    if (!design) return null;
    const params = withoutLowProfileBase(design.params);
    const meshRef = Object.values(params.meshAssets ?? {}).some(isMeshAssetRef);
    return inDesignerRange(params) && !meshRef ? { name: design.name, params } : null;
  } catch {
    // The migration can throw on a value whose kind the structure check does not see.
    return null;
  }
}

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
 * When `isCurrent` turns false, the designer closed or the address changed, so
 * the rest of the work changes neither the editor nor the address.
 */
export async function openDesignLink(
  value: string,
  t: TFunction,
  isCurrent: () => boolean = () => true
): Promise<void> {
  const leave = (id: string | null): void => {
    window.history.replaceState({ designId: id }, '', buildDesignerUrl(id));
    dispatchSyntheticPopstate();
  };
  const decoded = await decodeDesignLink(value);
  const design = isOk(decoded) ? linkedDesign(decoded.value, t) : null;
  await designerReady();
  if (!isCurrent()) return;
  const open = useDesignerStore.getState().currentDesignId;
  if (design === null) {
    leave(open);
    toast(t('binDesigner.invalidDesignFile'), 'error');
    return;
  }
  const settled = await settleDesignSaves();
  if (!isCurrent()) return;
  if (!settled) {
    leave(open);
    toast(t('header.saveFailed'), 'error');
    return;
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
  if (!isCurrent()) return;
  if (!isOk(saved)) {
    toast(t('header.saveFailed'), 'error');
    return;
  }
  setActiveDesignId(saved.value.id);
  useDesignerStore.getState().loadDesign(saved.value);
  leave(saved.value.id);
  toast(t('binDesigner.importDesignSuccess', { name: saved.value.name }), 'success');
}
