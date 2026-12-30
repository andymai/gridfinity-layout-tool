/**
 * Concrete `DesignStorePort` for the bin-designer feature.
 *
 * Lives here (not in `core/`) because it touches `DesignerStorage` and
 * `customBinRegistry`, which own `BinParams`/`SavedDesign`/`CustomBinRef` —
 * types core cannot import. Registered with the port at the `shared/`
 * composition root at app boot.
 *
 * Each method `import()`s the underlying module on first use so the
 * IndexedDB/registry code stays out of any eager chunk that only needs the
 * adapter reference — the same code-splitting the old dynamic imports in
 * `core/storage` provided, now on an allowed feature-internal edge.
 *
 * Every design core loads leaves the device (layout file export, cloud share,
 * bulk archive), so `loadDesign` hands back its meshes inline, and a design
 * whose mesh file is missing fails with `STORAGE_MESH_MISSING`.
 */

import type {
  DesignStorePort,
  DesignSummary,
  LoadedDesignData,
  PreparedBinParams,
  SaveDesignInput,
  SavedDesignData,
} from '@/core/storage/designStorePort';
import { createLogger } from '@/core/logger';
import { err, isErr, isOk, ok, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';
import { isUntouchedDefault } from '@/features/bin-designer/utils/untouchedDesign';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import type { ItemEnvelope } from '@/shared/types/item';

const logger = createLogger('DesignStoreAdapter');

async function storeDesign(input: SaveDesignInput): Promise<Result<SavedDesign, StorageError>> {
  const storage = await import('@/features/bin-designer/storage/DesignerStorage');
  const { id, mayReplace } = input;
  const saveDesign: typeof storage.saveDesign = (design) =>
    id !== undefined && mayReplace
      ? storage.saveDesignOver({ ...design, id }, mayReplace)
      : storage.saveDesign(design);
  if (input.kind === 'assembly' && input.envelope) {
    const { assemblyDescriptor } = await import('@/shared/items/assembly/descriptor');
    const envelope = input.envelope as ItemEnvelope;
    return saveDesign({
      id: input.id,
      name: input.name,
      kind: 'assembly',
      envelope,
      // Migration is the trust boundary: an embedded or shared structure
      // gets schema-salvaged node-by-node, exactly like a sync payload.
      structure: assemblyDescriptor.migrate(input.structure, envelope),
      thumbnail: input.thumbnail,
      exportFileNameConfig: input.exportFileNameConfig,
    });
  }
  return saveDesign({
    id: input.id,
    name: input.name,
    params: input.params as BinParams,
    thumbnail: input.thumbnail,
    exportFileNameConfig: input.exportFileNameConfig,
  });
}

async function registerSaved(design: SavedDesign): Promise<void> {
  const warn = (error: unknown): void =>
    logger.warn('Registering a restored design failed', { id: design.id, error });
  try {
    const { registerDesign } = await import('@/features/bin-designer/store/customBinRegistry');
    const registered = registerDesign(design);
    if (isErr(registered)) warn(registered.error);
  } catch (error) {
    warn(error);
  }
}

const loadCheck = () => import('@/features/bin-designer/utils/storableParams');

export const designStoreAdapter: DesignStorePort = {
  async loadDesign(
    id: DesignId,
    options: { readonly meshRefs?: boolean } = {}
  ): Promise<Result<LoadedDesignData, StorageError>> {
    const [{ loadDesign }, { inlineHolderMeshes }] = await Promise.all([
      import('@/features/bin-designer/storage/DesignerStorage'),
      import('@/shared/generation/meshRefs'),
    ]);
    const loaded = await loadDesign(id);
    if (!isOk(loaded) || options.meshRefs === true) return loaded;
    return inlineHolderMeshes(loaded.value);
  },

  async forRecipient(design: LoadedDesignData): Promise<LoadedDesignData> {
    if (!design.params) {
      const { capAssemblyCopies } = await import('@/shared/items/assembly/descriptor');
      return capAssemblyCopies(design);
    }
    const { migrateParams } = await import('@/features/bin-designer/constants/paramMigration');
    return { ...design, params: migrateParams(design.params) };
  },

  async saveDesign(input: SaveDesignInput): Promise<Result<SavedDesignData, StorageError>> {
    const saved = await storeDesign(input);
    if (isOk(saved)) await registerSaved(saved.value);
    return saved;
  },

  async prepareBinParams(params: unknown): Promise<PreparedBinParams | null> {
    const { toStorable } = await loadCheck();
    return toStorable(params);
  },

  async loadBinParamsCheck(): Promise<Result<void, StorageError>> {
    try {
      await loadCheck();
      return ok(undefined);
    } catch (error) {
      return err(storageUnavailable('indexedDB', error));
    }
  },

  async listDesignSummaries(
    options: { readonly thumbnails?: boolean } = {}
  ): Promise<Result<DesignSummary[], StorageError>> {
    const [{ listDesigns }, { listDesignVersionDates }] = await Promise.all([
      import('@/features/bin-designer/storage/DesignerStorage'),
      import('@/features/bin-designer/storage/DesignVersionService'),
    ]);
    const designs = await listDesigns();
    if (!isOk(designs)) return designs;
    // Version dates only sharpen the summary, so a failed read leaves them empty.
    const versions = await listDesignVersionDates();
    const versionDates = new Map<string, string[]>();
    if (isOk(versions)) {
      for (const version of versions.value) {
        const dates = versionDates.get(version.designId) ?? [];
        dates.push(version.createdAt);
        versionDates.set(version.designId, dates);
      }
    }
    // Duplicating one's own published design records lineage too; its parent is
    // then a design this library published, which a remix by someone else is not.
    const ownPublished = new Set(designs.value.map((design) => design.publishedId ?? null));
    return ok(
      designs.value.map((design) => ({
        id: design.id,
        name: design.name,
        createdAt: design.createdAt,
        updatedAt: design.updatedAt,
        ...(design.params ? { params: design.params } : {}),
        ...(design.kind ? { kind: design.kind } : {}),
        ...(design.envelope ? { envelope: design.envelope } : {}),
        ...(design.structure ? { structure: design.structure } : {}),
        thumbnail: options.thumbnails === false ? null : design.thumbnail,
        remixed: design.lineage ? !ownPublished.has(design.lineage.parentId) : false,
        untouched: design.params ? isUntouchedDefault(design.params) : false,
        versionDates: versionDates.get(design.id) ?? [],
      }))
    );
  },
};
