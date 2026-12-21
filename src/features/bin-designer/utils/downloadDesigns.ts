import { isErr } from '@/core/result';
import type { SavedDesign } from '../types';
import { downloadDesignAsFile } from './designJson';
import { isBinDesign } from './designKind';

export interface DesignDownloads {
  readonly saved: number;
  readonly failed: readonly string[];
  /** A stored mesh file is gone, so the design is not complete on this device. */
  readonly meshMissing: boolean;
}

/** Downloads each bin design as its own editable JSON file. */
export async function downloadDesigns(designs: readonly SavedDesign[]): Promise<DesignDownloads> {
  const bins = designs.filter(isBinDesign);
  const results = await Promise.all(
    bins.map(({ name, params }) => downloadDesignAsFile(name, params))
  );
  const failed = bins.filter((_, i) => isErr(results[i])).map(({ id }) => id);
  return {
    saved: bins.length - failed.length,
    failed,
    meshMissing: results.some((r) => isErr(r) && r.error.code === 'STORAGE_MESH_MISSING'),
  };
}
