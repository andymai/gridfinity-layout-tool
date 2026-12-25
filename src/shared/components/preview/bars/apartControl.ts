/** How a part slides away from the rest of the model. */
export interface PartSlide {
  readonly value: number;
  readonly max: number;
  readonly unit: string;
  readonly together: string;
  readonly apart: string;
  /** What the slider does, for a screen reader. */
  readonly action: string;
  readonly onChange: (value: number) => void;
}

/** A part that comes off the rest of the model. */
export interface LoosePart {
  readonly id: string;
  readonly name: string;
  /** Absent for one that moves only along with another. */
  readonly slide?: PartSlide;
  /** Absent for one that can't be left out of the view. */
  readonly hide?: { readonly hidden: boolean; readonly onChange: (hidden: boolean) => void };
}

export interface ApartControl {
  /** Absent on a model of one piece. */
  readonly pieces?: { readonly apart: boolean; readonly onChange: (apart: boolean) => void };
  readonly parts: readonly LoosePart[];
}

export const canTakeApart = ({ pieces, parts }: ApartControl): boolean =>
  pieces !== undefined || parts.length > 0;
