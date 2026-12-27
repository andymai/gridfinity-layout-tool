/**
 * Domain layer - pure business logic for design linking.
 *
 * Re-exports all domain functions for convenient importing.
 */

// Linking rules and validation
export {
  dimensionsFitAllowingRotation,
  footprintFitsAllowingRotation,
  compareDimensions,
  checkSyncEligibility,
  checkBatchSyncEligibility,
  planSiblingCascade,
} from './linkingRules';
export { syncDeclineKey } from './syncDeclineKey';

// Sync operations and transformations
export {
  acrossTurn,
  standsTurned,
  onTopOf,
  turnedSince,
  turnedSize,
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
