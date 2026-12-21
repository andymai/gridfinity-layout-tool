export interface SizeRange {
  readonly from: number;
  readonly to: number;
  readonly step: number;
}

export interface SizeRanges {
  readonly width: SizeRange;
  readonly depth: SizeRange;
  readonly height: SizeRange;
}
