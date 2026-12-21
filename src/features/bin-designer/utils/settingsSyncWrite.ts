import { isErr, isOk } from '@/core/result';
import { createLogger } from '@/core/logger';
import type { DesignId } from '@/core/types';
import { designId as toDesignId } from '@/core/types';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import {
  createDesignVersion,
  deleteDesignVersion,
  listDesignVersions,
  settleAutomaticCopy,
} from '@/features/bin-designer/storage/DesignVersionService';
import { loadDesign, replaceDesignParams } from '@/features/bin-designer/storage/DesignerStorage';
import type { ReplacedParams } from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import type { BinParams, DesignVersionSummary, SavedDesign } from '@/features/bin-designer/types';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { sameJson } from '@/shared/utils/stableJson';
import { isBinDesign } from './designKind';
import type { SettingsSync, SkippedSetting, SyncSettingId } from './settingsSync';

const logger = createLogger('settingsSyncWrite');

/** A sync over a whole library must not fill the account's version quota. */
const AUTOMATIC_COPIES_PER_DESIGN = 3;

export interface SyncedDesign {
  readonly id: DesignId;
  readonly name: string;
  readonly before: BinParams;
  readonly after: BinParams;
  readonly versionId: string;
}

export interface SyncWriteOutcome {
  readonly synced: readonly SyncedDesign[];
  /** The settings that some designs did not take, by design. */
  readonly skipped: readonly {
    readonly id: DesignId;
    readonly name: string;
    readonly settings: readonly SkippedSetting[];
  }[];
  /** The designs that could not be saved. They are as they were. */
  readonly failed: readonly string[];
  /** The versions that a full history dropped for the new copies. */
  readonly evicted: readonly Pick<DesignVersionSummary, 'name' | 'origin'>[];
}

type BinDesign = SavedDesign & { readonly params: BinParams };

const asBin = (design: SavedDesign): BinDesign | null => (isBinDesign(design) ? design : null);

/**
 * Whether the editor shows this design with other settings than storage holds,
 * or shows a proposal over it. A write under either would be lost or be shown
 * as something else.
 */
function editorIsAhead(design: BinDesign): boolean {
  const { currentDesignId, params } = useDesignerStore.getState();
  if (currentDesignId !== design.id) return false;
  return isDesignPreviewActive() || !sameJson(migrateParams(params), design.params);
}

function announce({ saved, variants }: ReplacedParams): void {
  for (const design of [saved, ...variants]) {
    if (!isBinDesign(design)) continue;
    registerDesign(design);
    const { width, depth, height } = design.params;
    emitSyncEvent({
      type: 'design-saved',
      designId: design.id,
      dimensions: { width, depth, height },
    });
  }
}

/** The open design, when it is a variant of `parentId`: a write to the parent rewrites it. */
async function openVariantOf(parentId: DesignId): Promise<BinDesign | null> {
  const { currentDesignId } = useDesignerStore.getState();
  if (currentDesignId === null || currentDesignId === parentId) return null;
  const open = await loadDesign(toDesignId(currentDesignId));
  return isOk(open) && open.value.variantOf === parentId ? asBin(open.value) : null;
}

/** `stuck`: the write landed, and taking it back failed, so its copy must stay. */
type Written = BinParams | 'unwritten' | 'stuck';

/**
 * Writes `params` over the design as it was read, and moves the open editor
 * with it, also when it shows a variant of the design. When the editor changed
 * while the write waited, its next autosave would put the old settings back,
 * so the write is taken back.
 */
async function writeParams(design: BinDesign, params: BinParams): Promise<Written> {
  const variant = await openVariantOf(design.id);
  if (variant !== null && editorIsAhead(variant)) return 'unwritten';
  const before = useDesignerStore.getState();
  const written = await replaceDesignParams(design.id, design.params, params);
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
    editor.restoreVersion({ name: editor.designName, params: open.params });
  }
  return saved.params ?? params;
}

/**
 * A variant takes its settings from its parent. One whose parent is gone is a
 * design of its own. Null: the parent could not be read.
 */
async function followsParent({ variantOf }: SavedDesign): Promise<boolean | null> {
  if (variantOf === undefined) return false;
  const parent = await loadDesign(variantOf);
  if (isOk(parent)) return asBin(parent.value) !== null;
  return parent.error.code === 'STORAGE_NOT_FOUND' ? false : null;
}

/** A pinned copy is one the maker chose to keep. */
async function dropCopy(id: DesignId, versionId: string): Promise<void> {
  const listed = await listDesignVersions(id);
  const copy = isOk(listed) ? listed.value.find((version) => version.id === versionId) : undefined;
  if (copy !== undefined && copy.pinned !== true) await deleteDesignVersion(versionId);
}

/**
 * Writes the ticked settings to each design, one after the other. Each one is
 * read again here and saved as a version first: without that copy, nothing is
 * written to it.
 */
export async function writeSettingsSync(
  sync: SettingsSync,
  targets: readonly Pick<SavedDesign, 'id' | 'name'>[],
  ticked: readonly SyncSettingId[],
  versionName: string
): Promise<SyncWriteOutcome> {
  const synced: SyncedDesign[] = [];
  const skipped: { id: DesignId; name: string; settings: readonly SkippedSetting[] }[] = [];
  const failed: string[] = [];
  const evicted: Pick<DesignVersionSummary, 'name' | 'origin'>[] = [];
  for (const { id, name } of targets) {
    const loaded = await loadDesign(id);
    if (isErr(loaded)) {
      failed.push(name);
      continue;
    }
    const design = asBin(loaded.value);
    if (design === null) continue;
    const follows = await followsParent(design);
    // A design that became a variant after the preview takes its settings from its parent now.
    if (follows !== false) failed.push(design.name);
    if (follows !== false) continue;
    const result = sync.apply(design.params, ticked);
    if (result.skipped.length > 0) {
      skipped.push({ id, name: design.name, settings: result.skipped });
    }
    if (result.changed.length === 0) continue;
    if (editorIsAhead(design)) {
      failed.push(design.name);
      continue;
    }
    // No eviction yet: a copy that fails must not cost the maker a version.
    const version = await createDesignVersion(
      id,
      versionName,
      { name: design.name, params: design.params },
      design.thumbnail,
      'pre-restore',
      { evict: false }
    );
    if (isErr(version)) {
      failed.push(design.name);
      continue;
    }
    const copy = version.value.version;
    const after = editorIsAhead(design) ? 'unwritten' : await writeParams(design, result.params);
    if (typeof after === 'string') {
      if (after === 'unwritten') await deleteDesignVersion(copy.id);
      failed.push(design.name);
      continue;
    }
    const settled = await settleAutomaticCopy(id, copy, AUTOMATIC_COPIES_PER_DESIGN);
    if (isOk(settled)) {
      evicted.push(...settled.value);
    } else {
      logger.warn('Making room for a copy of copied settings failed', { id, error: settled.error });
    }
    synced.push({ id, name: design.name, before: design.params, after, versionId: copy.id });
  }
  return { synced, skipped, failed, evicted };
}

/**
 * Puts each design back as it was before the sync. A design that changed since
 * then stays as it is; its copy from before the sync is in its versions.
 */
export async function undoSettingsSync(
  synced: readonly SyncedDesign[]
): Promise<{ readonly undone: number; readonly kept: number }> {
  let undone = 0;
  let kept = 0;
  for (const { id, before, after, versionId } of synced) {
    const loaded = await loadDesign(id);
    if (isErr(loaded) && loaded.error.code === 'STORAGE_NOT_FOUND') continue;
    const design = isOk(loaded) ? asBin(loaded.value) : null;
    const back =
      design !== null &&
      sameJson(design.params, migrateParams(after)) &&
      !editorIsAhead(design) &&
      typeof (await writeParams(design, before)) !== 'string';
    if (!back) {
      kept += 1;
      continue;
    }
    await dropCopy(id, versionId);
    undone += 1;
  }
  return { undone, kept };
}
