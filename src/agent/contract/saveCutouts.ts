import { z } from 'zod';
import { DESIGN_HASH_PREFIX, DESIGN_LINK_MAX_CHARS } from '@/shared/plan/designLink';

export const SAVE_CUTOUTS_LIMITS = {
  POCKETS: 50,
  /** The server's library keeps 80 characters of a name. */
  NAME: 80,
} as const;

export const saveCutoutsInput = z.object({
  base: z
    .string()
    .max(DESIGN_LINK_MAX_CHARS + 200)
    .refine(
      (link) => link.includes(DESIGN_HASH_PREFIX),
      'Give a link from an earlier design_bin result.'
    )
    .describe('The link from an earlier design_bin result that holds the pockets.'),
  pockets: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(SAVE_CUTOUTS_LIMITS.POCKETS)
    .describe(
      'The ids of the pockets to save, as design_bin lists them. A pocket in a group brings its whole group, so a finger cut comes with its pocket.'
    ),
  name: z
    .string()
    .trim()
    .min(1)
    .max(SAVE_CUTOUTS_LIMITS.NAME)
    .describe("The name of the item in the maker's cutout library, such as the name of the tool."),
});
export type SaveCutoutsInput = z.infer<typeof saveCutoutsInput>;

export const savedCutoutsData = z.object({
  itemId: z.string().max(64),
  name: z.string(),
  cutouts: z.number().int().describe('The cutouts in the item, with the members of each group.'),
});
export type SavedCutoutsData = z.infer<typeof savedCutoutsData>;

export const SAVE_CUTOUTS_DESCRIPTION =
  "Save pockets of a bin design as one new item in the signed-in maker's cutout library. In the bin designer, the maker can then place the item in other bins. Give the link of an earlier design_bin result and the ids of its pockets, as design_bin lists them. The item keeps the shape, the size, the depth and the fit of each pocket, and the pockets keep their places to each other. The item shows in the library on each device where the maker is signed in, after the next sync. Call it only when the maker asked to save to the library. Each call makes one more item, so do not call it again for the same pockets. Returns the id of the new item.";
