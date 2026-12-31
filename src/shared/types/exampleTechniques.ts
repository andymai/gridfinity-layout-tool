/**
 * Bin-designer technique tags. Used to categorize curated examples
 * (`src/features/bin-designer/types/exampleGallery.ts`) and, via
 * `deriveTechniques` in `src/shared/utils/communityTechniques.ts`, to
 * auto-tag community-published designs. Lives in shared/ (rather than
 * bin-designer/) so features/community can reference the same union
 * without a cross-feature import.
 */

export type ExampleTechnique =
  | 'compartments'
  | 'wallCutouts'
  | 'scoop'
  | 'interiorFillet'
  | 'labelTab'
  | 'slotted'
  | 'lid'
  | 'handles'
  | 'customShape'
  | 'wallPattern'
  | 'knifeSlots'
  | 'lowFront'
  | 'workshop';

export const TECHNIQUE_CONFIG: Record<ExampleTechnique, { readonly labelKey: string }> = {
  compartments: { labelKey: 'binExamples.technique.compartments' },
  wallCutouts: { labelKey: 'binExamples.technique.wallCutouts' },
  scoop: { labelKey: 'binExamples.technique.scoop' },
  interiorFillet: { labelKey: 'binExamples.technique.interiorFillet' },
  labelTab: { labelKey: 'binExamples.technique.labelTab' },
  slotted: { labelKey: 'binExamples.technique.slotted' },
  lid: { labelKey: 'binExamples.technique.lid' },
  handles: { labelKey: 'binExamples.technique.handles' },
  customShape: { labelKey: 'binExamples.technique.customShape' },
  wallPattern: { labelKey: 'binExamples.technique.wallPattern' },
  knifeSlots: { labelKey: 'binExamples.technique.knifeSlots' },
  lowFront: { labelKey: 'binExamples.technique.lowFront' },
  workshop: { labelKey: 'binExamples.technique.workshop' },
};

/**
 * The server gives no published design these tags, because an older app drops
 * a card with a tag that it does not know. So a community filter for one would
 * never match.
 */
export const EXAMPLE_ONLY_TECHNIQUES: readonly ExampleTechnique[] = ['lowFront'];
