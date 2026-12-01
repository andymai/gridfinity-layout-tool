export type RiskLevel = 'low' | 'medium' | 'high';

interface FeatureFlagBase {
  id: string;
  risk: RiskLevel;
  warning?: string;
}

interface EnglishFeatureFlag extends FeatureFlagBase {
  name: string;
  description: string;
}

/** A card in every language: its name, description and any warning are en.ts keys. */
interface TranslatedFeatureFlag extends FeatureFlagBase {
  nameKey: string;
  descriptionKey: string;
  warningKey?: string;
  warning?: never;
}

export type FeatureFlag = EnglishFeatureFlag | TranslatedFeatureFlag;

export interface LabsPreferences {
  enabledFeatures: Record<string, boolean>;
  lastModified: string;
  version: number;
}

export function createDefaultLabsPreferences(): LabsPreferences {
  return {
    enabledFeatures: {},
    lastModified: new Date().toISOString(),
    version: 1,
  };
}
