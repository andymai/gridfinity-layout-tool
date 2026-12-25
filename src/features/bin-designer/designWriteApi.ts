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
