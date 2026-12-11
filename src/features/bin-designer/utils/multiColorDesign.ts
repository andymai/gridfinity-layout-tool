import type { BinParams } from '../types';
import { computeActiveZones, isSingleColor } from '../types/featureColors';
import { anyCutoutColored } from '@/shared/generation/cutoutColorUnits';
import type { ExportFileFormat } from '@/shared/types/bin';
import { anyCompartmentColored } from './compartmentColorUnits';

/**
 * A colored cutout or compartment makes the design multi-color even with
 * feature colors off, so the 3MF export and its telemetry both gate on this.
 */
export function isMultiColorDesign(params: BinParams): boolean {
  return (
    params.featureColors.enabled ||
    anyCutoutColored(params.cutouts) ||
    anyCompartmentColored(params)
  );
}

/**
 * Whether the design shows more than one color, which STL and STEP drop. Zone
 * colors count only with feature colors on and a zone that differs from the body.
 */
export function showsColors(params: BinParams): boolean {
  if (anyCutoutColored(params.cutouts) || anyCompartmentColored(params)) return true;
  if (!params.featureColors.enabled) return false;
  return !isSingleColor(params.featureColors, computeActiveZones(params));
}

/** The format that the export dialog opens on for a design: 3MF keeps the colors. */
export function colorSafeFormat<Format extends ExportFileFormat>(
  params: BinParams,
  format: Format
): Format | '3mf' {
  return format !== '3mf' && showsColors(params) ? '3mf' : format;
}
