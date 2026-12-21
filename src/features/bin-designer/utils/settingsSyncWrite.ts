import { isErr, isOk } from '@/core/result';
import type { DesignId } from '@/core/types';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import {
  createDesignVersion,
  deleteDesignVersion,
  pruneAutomaticVersions,
} from '@/features/bin-designer/storage/DesignVersionService';
import { loadDesign, updateDesignParams } from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { isDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { sameJson } from '@/shared/utils/stableJson';
import { isBinDesign } from './designKind';
import type { SettingsSync, SkippedSetting, SyncSettingId } from './settingsSync';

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
    readonly name: string;
    readonly settings: readonly SkippedSetting[];
  }[];
  /** The designs that could not be saved. They are as they were. */
  readonly failed: readonly string[];
  /** The maker's own versions that a full history dropped for the new copy. */
  readonly evicted: readonly string[];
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

async function writeParams(design: BinDesign, params: BinParams): Promise<boolean> {
  const saved = await updateDesignParams(design.id, params);
  if (isErr(saved)) return false;
  registerDesign(saved.value);
  const { width, depth, height } = params;
  emitSyncEvent({
    type: 'design-saved',
    designId: design.id,
    dimensions: { width, depth, height },
  });
  // The open design keeps its undo history, so the sync is one step in it.
  const editor = useDesignerStore.getState();
  if (editor.currentDesignId === design.id) {
    editor.restoreVersion({ name: editor.designName, params });
  }
  return true;
}

/** A variant takes its settings from its parent. One whose parent is gone is a design of its own. */
async function followsParent({ variantOf }: SavedDesign): Promise<boolean> {
  if (variantOf === undefined) return false;
  const parent = await loadDesign(variantOf);
  return isOk(parent) && asBin(parent.value) !== null;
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
  const skipped: { name: string; settings: readonly SkippedSetting[] }[] = [];
  const failed: string[] = [];
  const evicted: string[] = [];
  for (const { id, name } of targets) {
    const loaded = await loadDesign(id);
    if (isErr(loaded)) {
      failed.push(name);
      continue;
    }
    const design = asBin(loaded.value);
    if (design === null || (await followsParent(design))) continue;
    const result = sync.apply(design.params, ticked);
    if (result.skipped.length > 0) skipped.push({ name: design.name, settings: result.skipped });
    if (result.changed.length === 0) continue;
    // Before the copy too: making one can push an older version out.
    if (editorIsAhead(design)) {
      failed.push(design.name);
      continue;
    }
    const version = await createDesignVersion(
      id,
      versionName,
      { name: design.name, params: design.params },
      design.thumbnail,
      'pre-restore'
    );
    if (isErr(version)) {
      failed.push(design.name);
      continue;
    }
    const versionId = version.value.version.id;
    evicted.push(
      ...version.value.evicted.filter((old) => old.origin === 'manual').map((old) => old.name)
    );
    if (editorIsAhead(design) || !(await writeParams(design, result.params))) {
      await deleteDesignVersion(versionId);
      failed.push(design.name);
      continue;
    }
    await pruneAutomaticVersions(id, AUTOMATIC_COPIES_PER_DESIGN);
    synced.push({
      id,
      name: design.name,
      before: design.params,
      after: result.params,
      versionId,
    });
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
    const design = isOk(loaded) ? asBin(loaded.value) : null;
    if (design === null) continue;
    const moved = !sameJson(design.params, migrateParams(after));
    if (moved || editorIsAhead(design) || !(await writeParams(design, before))) {
      kept += 1;
      continue;
    }
    await deleteDesignVersion(versionId);
    undone += 1;
  }
  return { undone, kept };
}
