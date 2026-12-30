import { isErr, isOk } from '@/core/result';
import type { DesignId } from '@/core/types';
import { designId as toDesignId } from '@/core/types';
import { trackDesignWrite } from '@/features/bin-designer/hooks/designSaveGate';
import { loadDesign, replaceDesignParams } from '@/features/bin-designer/storage/DesignerStorage';
import type { ReplacedParams } from '@/features/bin-designer/storage/DesignerStorage';
import { announceSavedDesign } from '@/features/bin-designer/storage/announceDesign';
import { noteStoredBase } from '@/features/bin-designer/storage/storedBase';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { migrateStoredParams } from '@/features/bin-designer/utils/storedParams';
import { sameJson } from '@/shared/utils/stableJson';
import { isBinDesign } from './designKind';

export type BinDesign = SavedDesign & { readonly params: BinParams };

export const asBin = (design: SavedDesign): BinDesign | null =>
  isBinDesign(design) ? design : null;

/**
 * Whether the editor shows this design with other settings than storage holds,
 * or shows a proposal over it. A write under either would be lost or be shown
 * as something else.
 */
export function editorIsAhead(design: BinDesign): boolean {
  const { currentDesignId, params } = useDesignerStore.getState();
  if (currentDesignId !== design.id) return false;
  return isDesignPreviewActive() || !sameJson(migrateStoredParams(params), design.params);
}

function announce({ saved, variants }: ReplacedParams): void {
  for (const design of [saved, ...variants]) announceSavedDesign(design);
}

/** The open design, when it is a variant of `parentId`: a write to the parent rewrites it. */
async function openVariantOf(parentId: DesignId): Promise<BinDesign | null> {
  const { currentDesignId } = useDesignerStore.getState();
  if (currentDesignId === null || currentDesignId === parentId) return null;
  const open = await loadDesign(toDesignId(currentDesignId));
  return isOk(open) && open.value.variantOf === parentId ? asBin(open.value) : null;
}

/** `stuck`: the write landed, and taking it back failed, so its copy must stay. */
export type Written = BinParams | 'unwritten' | 'stuck';

/**
 * Writes `params` over the design as it was read, and moves the open editor
 * with it, also when it shows a variant of the design. When the editor changed
 * while the write waited, its next autosave would put the old settings back,
 * so the write is taken back. `stays` runs right before the write, and false stops it.
 */
export function writeParams(
  design: BinDesign,
  params: BinParams,
  stays?: () => boolean
): Promise<Written> {
  const write = writeAndMove(design, params, stays);
  // Not a save of the reader's own edit, so its failure stops no switch.
  const ended = (): boolean => true;
  trackDesignWrite(write.then(ended, ended));
  return write;
}

async function writeAndMove(
  design: BinDesign,
  params: BinParams,
  stays?: () => boolean
): Promise<Written> {
  const before = useDesignerStore.getState();
  const variant = await openVariantOf(design.id);
  if (editorIsAhead(design) || (variant !== null && editorIsAhead(variant))) return 'unwritten';
  const written = await replaceDesignParams(design.id, design.params, params, stays);
  if (isErr(written) || written.value === null) return 'unwritten';
  const { saved, variants } = written.value;
  const editor = useDesignerStore.getState();
  const open = [saved, ...variants].find((row) => row.id === editor.currentDesignId);
  const moved =
    editor.currentDesignId !== before.currentDesignId ||
    editor.params !== before.params ||
    isDesignPreviewActive();
  if (open !== undefined && moved) {
    const back = await replaceDesignParams(design.id, saved.params ?? params, design.params);
    if (isErr(back) || back.value === null) {
      announce(written.value);
      return 'stuck';
    }
    announce(back.value);
    return 'unwritten';
  }
  announce(written.value);
  // The open design keeps its undo history, so the sync is one step in it.
  if (open?.params !== undefined) {
    noteStoredBase(open);
    editor.restoreVersion({ name: editor.designName, params: open.params });
  }
  return saved.params ?? params;
}
