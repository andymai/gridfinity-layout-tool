import { z } from 'zod';
import { designBinData, designBinInput } from './designBin';

export const DESIGN_BINS_MAX = 8;

export const designBinsInput = z
  .object({
    designs: z
      .array(designBinInput)
      .min(1)
      .max(DESIGN_BINS_MAX)
      .describe('The designs to make. Each one is an input of design_bin, and none reads another.'),
  })
  .strict();
export type DesignBinsInput = z.infer<typeof designBinsInput>;

export const designBinsData = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        design: designBinData
          .nullable()
          .describe('The result of design_bin for this design. Null when the tool refused it.'),
        refusal: z
          .string()
          .nullable()
          .describe('Why the tool refused this design. Null when it made it.'),
      })
    )
    .describe('One result for each design, in the order of the call.'),
});
export type DesignBinsData = z.infer<typeof designBinsData>;
