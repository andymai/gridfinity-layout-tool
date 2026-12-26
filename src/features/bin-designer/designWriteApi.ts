import type { BinParams, SavedDesign } from './types';

/**
 * Writes `params` over a design as the caller read it, and moves the open editor with it.
 * `unwritten`: the design or its open editor changed since that read. `stuck`: it was written under
 * an edit in the open editor, whose save can still put the old settings back.
 * The writer loads on first use, so the eager feature barrel does not carry it.
 */
export async function writeOverDesign(
  design: SavedDesign,
  params: BinParams,
  stays?: () => boolean
): Promise<'written' | 'unwritten' | 'stuck'> {
  const { asBin, editorIsAhead, writeParams } = await import('./utils/writeOverDesign');
  const target = asBin(design);
  if (target === null || editorIsAhead(target)) return 'unwritten';
  const written = await writeParams(target, params, stays);
  return typeof written === 'string' ? written : 'written';
}

/** Whether the open editor holds an edit of this design that storage does not have yet. */
export async function isEditedInDesigner(design: SavedDesign): Promise<boolean> {
  const { asBin, editorIsAhead } = await import('./utils/writeOverDesign');
  const target = asBin(design);
  return target !== null && editorIsAhead(target);
}
