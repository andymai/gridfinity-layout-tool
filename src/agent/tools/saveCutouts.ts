import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { libraryContentOf, loadBinDesign } from '@/features/bin-designer/domain';
import type { PickedContent } from '@/features/bin-designer/domain';
import type { SaveCutoutsInput } from '../contract/saveCutouts';
import { baseDesign } from './designBin';

export interface LibraryCutouts {
  readonly name: string;
  readonly content: Extract<PickedContent, { kind: 'picked' }>['content'];
  readonly count: number;
}

const NOTHING = 'Nothing was saved.';

/** The pockets of a design link as one item of the cutout library, as the editor saves a selection. */
export async function cutoutsForLibrary(
  input: SaveCutoutsInput
): Promise<Result<LibraryCutouts, string>> {
  const design = await baseDesign(input.base);
  if (design === null) {
    return err(
      `That link holds no bin design. Give the link of an earlier design_bin result. ${NOTHING}`
    );
  }
  const settings = loadBinDesign(design.params);
  if (settings === null) {
    return err(`The bin designer does not load the design of that link. ${NOTHING}`);
  }
  const picked = libraryContentOf(settings, input.pockets);
  switch (picked.kind) {
    case 'unknown':
      return err(
        `The design has no pocket ${JSON.stringify(picked.id)}. ${
          picked.known.length === 0
            ? 'It has no pockets.'
            : `Its pockets: ${picked.known.join(', ')}.`
        } ${NOTHING}`
      );
    case 'mesh':
      return err(`A pocket from an imported model cannot go in the library from here. ${NOTHING}`);
    case 'empty':
      return err(`Those pockets have no size. ${NOTHING}`);
    case 'picked':
      return ok({ name: input.name, content: picked.content, count: picked.count });
  }
}
