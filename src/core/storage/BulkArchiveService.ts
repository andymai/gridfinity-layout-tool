/**
 * Bulk Archive Service - export/import all layouts as a single JSON archive.
 *
 * Archive format:
 * {
 *   _archive: { version, exportedFrom, exportedAt, layoutCount },
 *   layouts: [{ name, layout, linkedDesigns? }]
 * }
 */

import type { Layout, LayoutLibrary, DesignId } from '@/core/types';
import type {
  Result,
  StorageError,
  StorageMeshMissingError,
  StorageNotSavedError,
  LayoutLibraryLimitError,
} from '@/core/result';
import { err, isOk, isErr, ok, storageNotSaved } from '@/core/result';
import { CONSTRAINTS } from '@/core/constants';
import { loadLayoutAsync } from './LayoutService';
import { createLayoutEntry } from './LayoutManager';
import { importLayoutJSON, restoreEmbeddedDesigns } from './ShareService';
import { canStoreDesigns, getDesignStorePort } from './designStorePort';
import { namesLeftOut } from '@/shared/utils/designsLeftOut';
import { isRecord } from '@/shared/utils/isRecord';
import { createLogger } from '@/core/logger';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';

const logger = createLogger('BulkArchiveService');

interface LinkedDesignExport {
  readonly id: string;
  readonly name: string;
  readonly params?: unknown;
  readonly kind?: 'assembly';
  readonly envelope?: unknown;
  readonly structure?: unknown;
}

interface ArchiveLayoutEntry {
  readonly name: string;
  readonly layout: Layout;
  readonly linkedDesigns?: LinkedDesignExport[];
}

export interface LayoutArchive {
  readonly _archive: {
    readonly version: '1.0';
    readonly exportedFrom: string;
    readonly exportedAt: string;
    readonly layoutCount: number;
  };
  readonly layouts: ArchiveLayoutEntry[];
}

export interface ExportProgress {
  current: number;
  total: number;
}

export interface ExportResult {
  json: string;
  exported: number;
  skipped: number;
}

export interface ImportArchiveResult {
  imported: number;
  skipped: number;
  errors: string[];
  /** The names of the designs that were not stored. */
  leftOut?: readonly string[];
}
/**
 * Check if parsed JSON is a bulk archive (vs. a single layout).
 * Validates structural shape and version to fail fast on malformed archives.
 */
export function isArchiveFormat(data: unknown): data is LayoutArchive {
  if (typeof data !== 'object' || data === null) return false;
  if (!('_archive' in data) || !('layouts' in data)) return false;

  const root = data;

  // Validate _archive metadata
  if (typeof root._archive !== 'object' || root._archive === null) return false;
  const meta = root._archive as { version?: unknown };
  if (meta.version !== '1.0') return false;

  // Validate layouts array
  return Array.isArray(root.layouts);
}

/**
 * Export all layouts in the library as a JSON archive string.
 * Loads each layout from storage and bundles them together.
 *
 * Fails when a linked design's mesh file is missing: the design exists, so
 * archiving the layout without it would leave a bin naming a design the
 * archive does not hold.
 */
export async function exportAllLayouts(
  library: LayoutLibrary,
  onProgress?: (progress: ExportProgress) => void
): Promise<Result<ExportResult, StorageMeshMissingError>> {
  const total = library.entries.length;
  const layouts: ArchiveLayoutEntry[] = [];
  let skipped = 0;

  for (let i = 0; i < library.entries.length; i++) {
    const entry = library.entries[i];
    onProgress?.({ current: i + 1, total });

    try {
      const layout = await loadLayoutAsync(entry.id);
      if (!layout) {
        skipped++;
        continue;
      }

      // Collect linked designs if any bins reference them
      const designIds = new Set<DesignId>();
      for (const bin of layout.bins) {
        if (bin.linkedDesignId) {
          designIds.add(bin.linkedDesignId);
        }
      }

      let linkedDesigns: LinkedDesignExport[] | undefined;
      if (designIds.size > 0) {
        linkedDesigns = [];
        try {
          // The port loads designs through the bin-designer adapter without a
          // core → feature import. A null port (feature not registered) leaves
          // the array empty, so the layout exports without linked designs.
          const port = getDesignStorePort();
          if (port !== null) {
            for (const id of designIds) {
              const result = await port.loadDesign(id);
              if (!isOk(result)) {
                if (result.error.code === 'STORAGE_MESH_MISSING') return err(result.error);
                continue;
              }
              const design = result.value;
              if (design.params) {
                linkedDesigns.push({ id: design.id, name: design.name, params: design.params });
              } else if (design.kind === 'assembly' && design.envelope && design.structure) {
                linkedDesigns.push({
                  id: design.id,
                  name: design.name,
                  kind: 'assembly',
                  envelope: design.envelope,
                  structure: design.structure,
                });
              }
            }
          }
        } catch {
          // Designer storage unavailable — skip linked designs
        }
        if (linkedDesigns.length === 0) linkedDesigns = undefined;
      }

      layouts.push({
        name: entry.name,
        layout,
        ...(linkedDesigns ? { linkedDesigns } : {}),
      });
    } catch {
      // Skip layouts that can't be loaded
      skipped++;
    }
  }

  const archive: LayoutArchive = {
    _archive: {
      version: '1.0',
      exportedFrom: 'https://gridfinitylayouttool.com',
      exportedAt: new Date().toISOString(),
      layoutCount: layouts.length,
    },
    layouts,
  };

  return ok({
    json: JSON.stringify(archive),
    exported: layouts.length,
    skipped,
  });
}

/**
 * Save all layouts as a single JSON archive file through the user's export
 * destination. Fails, saving nothing, when a linked design's mesh file is
 * missing. Resolves once the file is saved locally (downloaded or written to
 * the export folder); an upload to the export URL carries on afterwards.
 */
export async function downloadArchive(
  library: LayoutLibrary,
  onProgress?: (progress: ExportProgress) => void
): Promise<Result<ExportResult, StorageMeshMissingError | StorageNotSavedError>> {
  primeExportFolder();
  const exported = await exportAllLayouts(library, onProgress);
  if (!isOk(exported)) return exported;
  const result = exported.value;
  const blob = new Blob([result.json], { type: 'application/json' });
  const date = new Date().toISOString().slice(0, 10);
  const saved = await deliverExport(blob, `gridfinity-layouts-${date}.json`);
  return saved ? exported : err(storageNotSaved());
}
/**
 * Parse and validate a bulk archive from raw JSON.
 * Returns null if the JSON is not in archive format.
 */
export function parseArchive(json: string): LayoutArchive | null {
  try {
    const data = JSON.parse(json) as unknown;
    if (!isArchiveFormat(data)) return null;
    return data;
  } catch {
    return null;
  }
}

interface ReadEntry {
  readonly name: string | undefined;
  readonly layout: unknown;
  readonly linkedDesigns: readonly unknown[];
}

function readEntry(entry: unknown): ReadEntry | null {
  if (!isRecord(entry)) return null;
  const { name, layout, linkedDesigns } = entry;
  return {
    name: typeof name === 'string' ? name : undefined,
    layout,
    linkedDesigns: Array.isArray(linkedDesigns) ? linkedDesigns : [],
  };
}

/**
 * Import all layouts from an archive into the library.
 * Each layout gets new IDs to prevent collisions.
 */
export async function importArchive(
  archive: LayoutArchive,
  library: LayoutLibrary,
  onProgress?: (progress: ExportProgress) => void
): Promise<{
  result: ImportArchiveResult;
  library: LayoutLibrary;
}> {
  const total = archive.layouts.length;
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  let currentLibrary = library;
  const storedDesigns = new Map<string, DesignId>();
  const triedDesigns: (readonly unknown[])[] = [];

  // Pre-check: how many slots are available?
  const availableSlots = CONSTRAINTS.LAYOUTS_MAX - currentLibrary.entries.length;
  if (availableSlots <= 0) {
    return {
      result: {
        imported: 0,
        skipped: total,
        errors: [`Library is full (${CONSTRAINTS.LAYOUTS_MAX} layouts maximum)`],
      },
      library: currentLibrary,
    };
  }
  const entries = archive.layouts.map(readEntry);
  const designs = entries.flatMap((entry) => entry?.linkedDesigns ?? []);
  if (isErr(await canStoreDesigns(designs))) {
    const errors = ['The designs of the archive could not be stored now'];
    return { result: { imported: 0, skipped: total, errors }, library };
  }

  for (const [i, archiveEntry] of entries.entries()) {
    onProgress?.({ current: i + 1, total });

    // Stop early if we've hit the library limit
    if (currentLibrary.entries.length >= CONSTRAINTS.LAYOUTS_MAX) {
      const remaining = total - i;
      errors.push(`Library full — ${remaining} layout(s) not imported`);
      skipped += remaining;
      break;
    }

    const label = archiveEntry?.name?.trim() ? `"${archiveEntry.name}"` : `Layout ${i + 1}`;
    if (!archiveEntry) {
      errors.push(`${label}: the entry is damaged`);
      skipped++;
      continue;
    }

    // Validate and regenerate all IDs to prevent collisions
    const layoutJson = JSON.stringify(archiveEntry.layout);
    const { layout: importedLayout, errors: validationErrors } = importLayoutJSON(layoutJson);
    if (!importedLayout) {
      errors.push(`${label}: ${validationErrors.join(', ')}`);
      skipped++;
      continue;
    }

    // Stored designs get new ids, so the layout is saved with its bins linked
    // to those. A layout whose designs cannot be stored is still worth having.
    let layout = importedLayout;
    if (archiveEntry.linkedDesigns.length > 0) {
      triedDesigns.push(archiveEntry.linkedDesigns);
      const designsJson = JSON.stringify({ linkedDesigns: archiveEntry.linkedDesigns });
      try {
        ({ layout } = await restoreEmbeddedDesigns(designsJson, importedLayout, storedDesigns));
      } catch (error) {
        logger.warn('Restoring the designs of an archived layout failed', { error });
      }
    }

    // Create entry via atomic operation
    const createResult: Result<
      { library: LayoutLibrary; layoutId: string },
      StorageError | LayoutLibraryLimitError
    > = await createLayoutEntry(layout, currentLibrary, {
      name: archiveEntry.name,
    });

    if (isErr(createResult)) {
      errors.push(`${label}: storage error`);
      skipped++;
      continue;
    }

    currentLibrary = createResult.value.library;
    imported++;
  }

  const leftOut = namesLeftOut(triedDesigns.flat(), new Set(storedDesigns.keys()));
  return {
    result: { imported, skipped, errors, leftOut },
    library: currentLibrary,
  };
}
