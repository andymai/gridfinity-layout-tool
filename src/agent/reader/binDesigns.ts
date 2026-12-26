import { createBinDesignsInput } from '../contract/binDesigns';
import type { CreateBinDesignsData } from '../contract/binDesigns';
import { problemFields } from './problemFields';

/** A new design for bins of one size, and how many bins link to it. */
export interface PlannedBinDesign {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly bins: number;
}

export interface BinDesignsPlan {
  readonly designs: readonly PlannedBinDesign[];
  /** Bins with no design that no plain design can be made for. */
  readonly left: number;
}

export const refusedBinDesigns = (reason: string): CreateBinDesignsData => ({
  outcome: 'refused',
  reason: reason.slice(0, 400),
});

/** Null: the reader can decide on the plan. */
export function binDesignsRefusal(
  { designs, left }: BinDesignsPlan,
  input: unknown
): CreateBinDesignsData | null {
  const parsed = createBinDesignsInput.safeParse(input);
  if (!parsed.success) {
    return refusedBinDesigns(
      `This tool takes no input: call it with an empty object.${problemFields(parsed.error)}`
    );
  }
  if (designs.length > 0) return null;
  return refusedBinDesigns(
    left === 0
      ? 'Each bin of the open layout links to a saved design already, or the layout has no bins.'
      : `${left} ${left === 1 ? 'bin has' : 'bins have'} no design, and no plain design fits them, such as the rest of a knife block. The reader opens each one and chooses a design.`
  );
}
