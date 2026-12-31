import { exportSTEP } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { createLogger } from '@/core/logger';
import { isOk } from '@/core/result';
import type { CombinedExportPiece, ExportFormat } from '../../bridge/types';
import type { DividerBedFit } from '@/shared/utils/dividerJoint';
import { planSeamsForSolid, splitFlatPart } from './flatPartSplit';
import type { FlatSplitPlan } from './flatPartSplit';
import { unwrapExportBlob } from './utils/exportUnwrap';
import { exportSolidToStl } from './utils/stlMeshFallback';

const logger = createLogger('flatPartExport');

export interface FlatPartExportOptions {
  /** Each part is labeled `<label>-part-1`, `-part-2` and so on. */
  readonly label: string;
  readonly format: ExportFormat;
  readonly tolerance: number;
  readonly angularTolerance: number;
  /** Turns each part to its print orientation; it consumes its input. */
  readonly orient?: (part: Shape3D) => Shape3D;
  /** Writes each part in place of the plain writer, after it is turned. */
  readonly write?: (part: Shape3D, label: string) => Promise<ArrayBuffer>;
}

/** Write `parts` as labeled export pieces. The caller keeps the shapes. */
async function exportLabeledParts(
  parts: readonly Shape3D[],
  options: FlatPartExportOptions
): Promise<CombinedExportPiece[]> {
  const pieces: CombinedExportPiece[] = [];
  for (let i = 0; i < parts.length; i++) {
    const label = `${options.label}-part-${i + 1}`;
    const data = options.write
      ? await options.write(parts[i], label)
      : options.format === 'step'
        ? await unwrapExportBlob(exportSTEP(parts[i]), 'STEP').arrayBuffer()
        : await exportSolidToStl(parts[i], label, options.tolerance, options.angularTolerance);
    pieces.push({ data, label });
  }
  return pieces;
}

/** What a part's joints need, apart from the seams that its bounds give. */
export type FlatPartJointRules = Pick<FlatSplitPlan, 'plateZ' | 'edgeInsetMm'>;

/**
 * Cut `solid` for `fit`'s bed and export its parts, which consumes it. Null
 * when it fits whole or the cut failed: the solid then stays with the caller,
 * which exports it whole.
 */
async function cutForBed(
  solid: Shape3D,
  fit: DividerBedFit,
  rules: FlatPartJointRules,
  options: FlatPartExportOptions
): Promise<CombinedExportPiece[] | null> {
  const seams = planSeamsForSolid(solid, fit);
  if (seams.x.length === 0 && seams.y.length === 0) return null;
  const split = splitFlatPart(solid, {
    ...rules,
    seamsX: seams.x,
    seamsY: seams.y,
    nozzleSizeMm: fit.nozzleSizeMm,
  });
  if (!isOk(split)) {
    logger.warn('[cutForBed] part left whole', {
      label: options.label,
      error: split.error.message,
    });
    return null;
  }
  const pending = [...split.value];
  const parts: Shape3D[] = [];
  try {
    while (pending.length > 0) {
      const part = pending.shift();
      if (part) parts.push(options.orient ? options.orient(part) : part);
    }
    return await exportLabeledParts(parts, options);
  } finally {
    for (const shape of [...parts, ...pending]) shape.delete();
  }
}

export type BedExport<T> = { readonly parts: CombinedExportPiece[] } | { readonly whole: T };

/**
 * Export `solid` as jointed parts for `fit`'s bed, or through `whole` when
 * there is no bed, it fits, or the cut failed. One build serves both, and
 * `solid` is consumed either way: `whole` takes it over.
 */
export async function exportForBed<T>(
  solid: Shape3D,
  fit: DividerBedFit | undefined,
  rules: FlatPartJointRules,
  options: FlatPartExportOptions,
  whole: (solid: Shape3D) => Promise<T>
): Promise<BedExport<T>> {
  let parts: CombinedExportPiece[] | null;
  try {
    parts = fit ? await cutForBed(solid, fit, rules, options) : null;
  } catch (e) {
    solid.delete();
    throw e;
  }
  return parts ? { parts } : { whole: await whole(solid) };
}

/** Write `solid` as the one piece `label`, which consumes it. */
export async function writeWholePart(
  solid: Shape3D,
  label: string,
  format: ExportFormat,
  tolerance: number,
  angularTolerance: number
): Promise<CombinedExportPiece> {
  try {
    const data =
      format === 'step'
        ? await unwrapExportBlob(exportSTEP(solid), 'STEP').arrayBuffer()
        : await exportSolidToStl(solid, label, tolerance, angularTolerance);
    return { data, label };
  } finally {
    solid.delete();
  }
}
