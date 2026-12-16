/**
 * Domain layer - pure business logic for design linking.
 *
 * Re-exports all domain functions for convenient importing.
 */

// Linking rules and validation
export {
  dimensionsFitAllowingRotation,
  footprintFitsAllowingRotation,
  syncDeclineKey,
  compareDimensions,
  checkSyncEligibility,
  checkBatchSyncEligibility,
  planSiblingCascade,
  generateDefaultDesignName,
} from './linkingRules';

// Sync operations and transformations
export {
  extractBinDimensions,
  extractDesignDimensions,
  createBinSyncUpdate,
  partitionSyncableByLock,
  formatDimension,
  formatDimensions,
} from './syncOperations';

// A resize that would grow a placement's end support past what fits
export { resizeBlockedBySupport, resizeOrder, supportBreaks } from './resizeSupport';

export { resizeLimitBreached } from './resizeLimits';
export type { ResizeLimit } from './resizeLimits';

// Complex geometry detection
export { hasComplexGeometry, getComplexityReasons } from './complexGeometry';
export type { ComplexityReason } from './complexGeometry';

// Linkage queries
export {
  getBinsLinkedToDesign,
  getLinkedDesignIds,
  getLinkedBins,
  binMatchesDesign,
  differsFromDesign,
  resolveLinkedDesign,
  linkedDesignExists,
} from './linkageQueries';
