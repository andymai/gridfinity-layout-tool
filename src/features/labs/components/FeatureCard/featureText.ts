import type { FeatureFlag } from '@/core/labs';

export function featureText(
  feature: FeatureFlag,
  t: (key: string) => string
): { readonly name: string; readonly description: string; readonly warning?: string } {
  if (!('nameKey' in feature)) {
    return { name: feature.name, description: feature.description, warning: feature.warning };
  }
  const warning = feature.warningKey ? t(feature.warningKey) : feature.warning;
  return { name: t(feature.nameKey), description: t(feature.descriptionKey), warning };
}
