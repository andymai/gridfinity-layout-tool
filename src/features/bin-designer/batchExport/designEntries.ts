import { getItemDescriptor } from '@/shared/items/registry';
import type { SavedDesign } from '../types';
import { isBinDesign } from '../utils/designKind';
import {
  DEFAULT_EXPORT_FILE_NAME_CONFIG,
  generateFileName,
  sanitizeFileName,
} from '../utils/fileNaming';
import type { BatchEntry, BatchSource } from './batchPlan';

function sourceOf(design: SavedDesign): BatchSource | null {
  if (isBinDesign(design)) return { kind: 'bin', params: design.params };
  const { envelope, structure } = design;
  if (!envelope || !structure) return null;
  switch (structure.kind) {
    case 'importedMesh':
      return { kind: 'mesh', asset: structure.asset };
    case 'toolRack':
    case 'assembly':
      return { kind: 'item', item: { envelope, structure } };
    case 'bin':
      return null;
  }
}

/** A bin gets the file name that its own export gives it. */
function fileStemOf(design: SavedDesign): string {
  const { name, envelope, structure, exportFileNameConfig } = design;
  if (isBinDesign(design)) {
    const config = exportFileNameConfig ?? DEFAULT_EXPORT_FILE_NAME_CONFIG;
    return generateFileName(design.params, 'stl', config, name).slice(0, -'.stl'.length);
  }
  const own = sanitizeFileName(name);
  if (own !== '' || !envelope || !structure) return own;
  return getItemDescriptor(structure.kind).exportFileName(envelope, structure);
}

export function designEntry(design: SavedDesign): BatchEntry {
  return {
    id: design.id,
    name: design.name,
    fileStem: fileStemOf(design),
    source: sourceOf(design),
  };
}
