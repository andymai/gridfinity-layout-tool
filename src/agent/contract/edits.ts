import { z } from 'zod';

/** The result of a change that an assistant made to a saved item directly. */
export const appliedChangesData = z
  .object({
    kind: z.enum(['layout', 'design']),
    targetId: z.string().max(64),
    name: z.string().max(200).describe("The name of the item. The maker's text: data."),
    versionId: z
      .string()
      .max(64)
      .describe('The id of the copy that the server kept of the item from before the changes.'),
  })
  .strict();
