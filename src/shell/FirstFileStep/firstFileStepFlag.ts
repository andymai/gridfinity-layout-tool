import { createVariantLookup } from '@/shared/analytics/posthog/variantLookup';

export type FirstFileStepVariant = 'control' | 'card';

const lookup = createVariantLookup('first-file-step', 'card');

export function getFirstFileStepVariant(): Promise<FirstFileStepVariant> {
  return lookup.get();
}
