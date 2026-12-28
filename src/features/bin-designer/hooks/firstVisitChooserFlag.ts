import { createVariantLookup } from '@/shared/analytics/posthog/variantLookup';

export type FirstVisitChooserVariant = 'control' | 'chooser';

const lookup = createVariantLookup('first-visit-chooser', 'chooser');

export function getFirstVisitChooserVariant(): Promise<FirstVisitChooserVariant> {
  return lookup.get();
}

export function _resetFirstVisitChooserFlagCache(): void {
  lookup.reset();
}
