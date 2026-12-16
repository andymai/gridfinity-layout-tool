/**
 * Constraint system public API.
 *
 * Import from '@/shared/constraints' for all constraint operations.
 */

export type {
  FeatureKey,
  FeatureChange,
  FeatureStatus,
  ConstraintResolution,
  ConstraintRule,
  ImplicationRule,
  FeatureManifest,
} from './types';

export { FEATURE_MANIFESTS } from './features';

export { CONSTRAINT_RULES, IMPLICATION_RULES } from './rules';

// Engine (resolution + queries)
export {
  resolveConstraints,
  getFeatureStatus,
  getAllFeatureStatuses,
  isFeatureActive,
} from './engine';
