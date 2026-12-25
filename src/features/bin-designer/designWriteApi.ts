import type { BinParams, SavedDesign } from './types';

/**
 * Writes `params` over a design as the caller read it, and moves the open editor with it.
 * Null: nothing was written, because the design or its open editor changed since that read.
 * The writer loads on first use, so the eager feature barrel does not carry it.
 */
export async function writeOverDesign(
  design: SavedDesign,
  params: BinParams
): Promise<BinParams | null> {
  const { asBin, editorIsAhead, writeParams } = await import('./utils/writeOverDesign');
  const target = asBin(design);
  if (target === null || editorIsAhead(target)) return null;
  const written = await writeParams(target, params);
  if (written === 'unwritten') return null;
  return written === 'stuck' ? params : written;
}

/** Whether the open editor holds an edit of this design that storage does not have yet. */
export async function isEditedInDesigner(design: SavedDesign): Promise<boolean> {
  const { asBin, editorIsAhead } = await import('./utils/writeOverDesign');
  const target = asBin(design);
  return target !== null && editorIsAhead(target);
}
