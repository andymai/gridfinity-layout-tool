import type { FeatureFlag } from '@/core/labs';

export function featureText(
  feature: FeatureFlag,
  t: (key: string) => string
): { readonly name: string; readonly description: string } {
  return 'nameKey' in feature
    ? { name: t(feature.nameKey), description: t(feature.descriptionKey) }
    : { name: feature.name, description: feature.description };
}
