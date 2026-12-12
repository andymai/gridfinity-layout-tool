export interface FeatureTipClip {
  readonly video: string;
  readonly poster: string;
}

/** A label under the clip that lights up while its part of the clip plays. */
export interface FeatureTipChip {
  readonly labelKey: string;
  readonly fromSeconds: number;
}

export interface FeatureTipEntry {
  readonly captionKey: string;
  readonly clips: Readonly<Record<'light' | 'dark', FeatureTipClip>>;
  readonly chips?: readonly FeatureTipChip[];
}
