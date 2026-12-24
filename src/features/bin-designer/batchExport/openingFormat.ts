import type { ExportFileFormat } from '@/shared/types/bin';
import type { SavedDesign } from '../types';
import { isBinDesign } from '../utils/designKind';
import { showsColors } from '../utils/multiColorDesign';

/** The format that the export window of saved designs opens with: only 3MF carries colors. */
export function batchOpeningFormat(designs: readonly SavedDesign[]): ExportFileFormat {
  if (designs.some((design) => isBinDesign(design) && showsColors(design.params))) return '3mf';
  return designs[0].exportFileNameConfig?.format ?? 'stl';
}
