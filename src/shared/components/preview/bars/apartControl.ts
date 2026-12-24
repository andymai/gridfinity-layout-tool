/** A part that slides away from the rest of the model. */
export interface LoosePart {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly max: number;
  readonly unit: string;
  /** What the two ends of the slider are called. */
  readonly together: string;
  readonly apart: string;
  /** What the slider does, for a screen reader. */
  readonly action: string;
  readonly onChange: (value: number) => void;
}

export interface ApartControl {
  /** Absent on a model of one piece. */
  readonly pieces?: { readonly apart: boolean; readonly onChange: (apart: boolean) => void };
  readonly parts: readonly LoosePart[];
}

export const canTakeApart = ({ pieces, parts }: ApartControl): boolean =>
  pieces !== undefined || parts.length > 0;
