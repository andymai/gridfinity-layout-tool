import { z } from 'zod';
import { MAX_MASK_DIMENSION } from '@/shared/utils/cellMask';

/** The structure only: `wellFormedCellMask` decides whether the shape applies. */
export const binCellMaskSchema = z.object({
  cols: z.number().int().min(1).max(MAX_MASK_DIMENSION),
  rows: z.number().int().min(1).max(MAX_MASK_DIMENSION),
  cells: z.array(z.union([z.literal(0), z.literal(1)])),
});
