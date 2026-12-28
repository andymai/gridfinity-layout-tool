/**
 * Design-store port — the seam that lets `core/storage` persist and read bin
 * designs without importing `features/bin-designer`.
 *
 * `core/` is infrastructure and must not depend on a feature (the
 * `boundaries/dependencies` rule makes `core → feature` a `disallow` edge).
 * Share/archive flows nonetheless need to load and save designs, so they talk
 * to this interface instead of `DesignerStorage`/`customBinRegistry` directly.
 * The concrete adapter lives in `features/bin-designer/storage/designStoreAdapter`
 * and is registered at the `shared/` composition root at app boot — mirroring
 * how the sync engine consumes `SyncAdapter`/`DesignAdapter`.
 *
 * Bin params are typed `unknown` here because `BinParams` lives in the feature
 * and core cannot import it; the concrete adapter re-narrows them (same pattern
 * as `DesignSyncPayload.params` in `@/core/sync/adapters/types`).
 */

import { ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { DesignId } from '@/core/types';

/** The slice of a stored design the share/archive flows read back on load. */
export interface LoadedDesignData {
  readonly id: DesignId;
  readonly name: string;
  /** Bin params (opaque; absent for non-bin design kinds). */
  readonly params?: unknown;
  /** Item kind for non-bin designs (opaque; the adapter narrows it). */
  readonly kind?: string;
  /** Envelope + structure for non-bin kinds (opaque, like `params`). */
  readonly envelope?: unknown;
  readonly structure?: unknown;
  readonly exportFileNameConfig?: unknown;
  /** ISO time of the last save. */
  readonly updatedAt?: string;
}

/** Bin params that a design from outside the app can be stored with. */
export interface PreparedBinParams {
  readonly params: unknown;
}

/** What core hands the port to persist a design. */
export interface SaveDesignInput {
  /** Omit to mint a fresh id; provide to upsert a specific design. */
  readonly id?: DesignId;
  readonly name: string;
  readonly params?: unknown;
  /**
   * Workshop assembly persistence: when `kind` is 'assembly' the adapter
   * gates `structure` through the descriptor's migration (schema salvage)
   * before saving — the same trust boundary the sync engine applies to a
   * remote payload. `params` is ignored for assembly saves.
   */
  readonly kind?: 'assembly';
  readonly envelope?: unknown;
  readonly structure?: unknown;
  readonly thumbnail: string | null;
  readonly exportFileNameConfig: null;
  /**
   * Asked about the stored design with this id, with no other save between the
   * answer and the write. On false the stored design stays, and is the result.
   */
  readonly mayReplace?: (stored: LoadedDesignData) => boolean;
}

/** One saved design, as a year in review reads it. */
export interface DesignSummary {
  readonly id: DesignId;
  readonly name: string;
  /** ISO timestamps, as the design store keeps them. */
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Migrated bin params; absent for tool racks, imported meshes and assemblies. */
  readonly params?: unknown;
  /** Item kind, envelope and structure for non-bin designs (opaque, like `params`). */
  readonly kind?: string;
  readonly envelope?: unknown;
  readonly structure?: unknown;
  readonly thumbnail: string | null;
  /** True when the design came from a community remix by another author. */
  readonly remixed: boolean;
  /** True while every field a person edits still holds the designer's default. */
  readonly untouched: boolean;
  /** ISO capture times of the design's saved versions. */
  readonly versionDates: readonly string[];
}

/** The slice of a saved design core reads back after a successful save. */
export interface SavedDesignData {
  readonly id: DesignId;
  readonly name: string;
  readonly updatedAt: string;
}

/**
 * The operations `core/storage` needs from the bin-designer feature.
 * Every method is async so the adapter can lazily `import()` the feature
 * chunk on first use, preserving the code-splitting the old dynamic imports
 * gave us.
 */
export interface DesignStorePort {
  /**
   * Mesh assets come back inline unless `meshRefs` is set, for a payload whose
   * mesh files travel apart from it.
   */
  loadDesign(
    id: DesignId,
    options?: { readonly meshRefs?: boolean }
  ): Promise<Result<LoadedDesignData, StorageError>>;
  /**
   * Stores a design and registers it, since the layout reads a linked bin's
   * palette entry, mesh cache key, height and slant from the registry. A failed
   * registration is logged, not returned: the design is stored, and the startup
   * pass registers it later.
   */
  saveDesign(input: SaveDesignInput): Promise<Result<SavedDesignData, StorageError>>;
  /**
   * Migrate the params of a design that arrives from outside the app (a layout
   * file, a share) before it is stored, or `null` when they cannot be: such a
   * design is skipped, because stored params that throw on migration break
   * every later read of the design.
   */
  prepareBinParams(params: unknown): Promise<PreparedBinParams | null>;
  /** Loads what `prepareBinParams` needs, or gives the error when it does not load. */
  loadBinParamsCheck?(): Promise<Result<void, StorageError>>;
  /**
   * Every saved design with its version dates. `thumbnails: false` drops the
   * thumbnails, for a caller that only needs dates.
   */
  listDesignSummaries(options?: {
    readonly thumbnails?: boolean;
  }): Promise<Result<DesignSummary[], StorageError>>;
}

let port: DesignStorePort | null = null;

/** Install the concrete port. Called once from the shared composition root. */
export function registerDesignStorePort(next: DesignStorePort): void {
  port = next;
}

/**
 * The installed port, or `null` before boot has registered it. Callers must
 * treat `null` as "no designs available" and fall back gracefully.
 */
export function getDesignStorePort(): DesignStorePort | null {
  return port;
}

/** Checks the envelope fields that the restore paths read. */
function isAssemblyEnvelope(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.width === 'number' &&
    typeof v.depth === 'number' &&
    typeof v.heightUnitMm === 'number' &&
    typeof v.gridUnitMm === 'number'
  );
}

function isAssemblyStructureShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const base = v.base as Record<string, unknown> | null | undefined;
  return (
    v.kind === 'assembly' &&
    Array.isArray(v.parts) &&
    typeof base === 'object' &&
    base !== null &&
    typeof base.floorThickness === 'number'
  );
}

/** Whether a design from outside is stored as an assembly. Each other one is stored as a bin. */
export function isAssemblyDesign(design: unknown): boolean {
  const { kind, envelope, structure } = (design ?? {}) as Partial<LoadedDesignData>;
  return kind === 'assembly' && isAssemblyEnvelope(envelope) && isAssemblyStructureShape(structure);
}

/**
 * Whether these designs from outside can be stored now. An import asks before it
 * stores anything, so that no layout is stored without its designs.
 */
export async function canStoreDesigns(
  designs: readonly unknown[] = []
): Promise<Result<void, StorageError>> {
  if (designs.every(isAssemblyDesign)) return ok(undefined);
  return (await port?.loadBinParamsCheck?.()) ?? ok(undefined);
}

/** Clear the installed port. For test teardown; not used in production. */
export function resetDesignStorePort(): void {
  port = null;
}
