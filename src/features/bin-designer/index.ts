/**
 * Bin Designer feature module — public API.
 *
 * Only symbols that external consumers (design-linking, App.tsx, shared/)
 * actually need are exported here. Internal implementation details stay
 * behind sub-barrel boundaries.
 *
 * If you need to add a new export, verify that the consumer cannot import
 * from @/shared/types/bin or @/shared/constants/bin instead.
 */

export type { BinParams, SavedDesign } from './types';
export type { CustomBinRef } from './store';

// --- Store ---
export {
  useDesignerStore,
  removeRegistryEntry,
  registerDesign,
  loadRegistry,
  subscribeToRegistry,
} from './store';
export { earlierFootprints, noteFootprint } from './store/earlierFootprints';
// Ghost pockets on the cutout board: a proposed change shown without touching
// the design, for Ask AI's cutout preview to drive from the shell.
export { showGhostPockets, clearGhostPockets, useGhostPockets } from './store';
export type { GhostPockets } from './store';

// --- Design preview ---
// A proposed design shown over the live 3D view. It writes nothing to the
// design until `applyDesignPreview` runs the caller's mutation. The calls load
// the preview controller on first use, so this barrel stays light.
export { startDesignPreview, clearDesignPreview, applyDesignPreview } from './designPreviewApi';
export {
  isDesignPreviewActive,
  useDesignPreviewActive,
  useDesignPreview,
} from './store/designPreview';
export type { DesignPreviewSession, DesignPreviewPhase } from './store/designPreview';

// --- Constants ---
// The client copy of the dimension limits that api/_lib/designerValidationConstants.ts enforces.
export {
  DESIGNER_CONSTRAINTS,
  fitsFootprint,
  fitsPatternSize,
  hasPatternSizeLimit,
  maxBinSide,
} from './constants';

// --- Storage ---
// `saveDesign` is exposed for design-linking's layout→single-bin merge, which
// must persist a full BinParams (compartment cells, texts) before navigating.
// The `createFrom=bin` query-string handoff cannot carry that payload.
export {
  announceSavedDesign,
  loadDesign,
  deleteDesign,
  listDesigns,
  updateDesignParams,
  writeDesignParams,
  replaceDesignParams,
  saveDesign,
} from './storage';
export { isEditedInDesigner, writeOverDesign } from './designWriteApi';
export { countNewlyClipped } from './resizeClipApi';
export { buildInBackground } from './backgroundBuildApi';
export { paramsAtSize } from './utils/paramWrite';
export { migrateStoredParams } from '@/features/bin-designer/utils/storedParams';
export { deleteDesignWithUndo } from './utils/undoableDelete';
export { ensureSlantRowDesign } from './utils/slantRowDesign';

// Concrete DesignStorePort. Exposed for `shared/storage/` to register with the
// core-owned port so core/storage can persist/read designs without a
// cross-boundary import (parallels `designAdapter` for sync below).
export { designStoreAdapter } from './storage/designStoreAdapter';

// --- Hooks ---
// Deep paths on purpose: the ./hooks barrel also re-exports useAutoSave /
// useThumbnailCapture, which import ./utils/thumbnail (full three.js namespace).
// This module loads at every app start with the design-linking dialogs, so going
// through the barrel would pull three core into every visit.
export { useBackgroundThumbnailRegen } from './hooks/useBackgroundThumbnailRegen';
export { useMeshFileMaintenance } from './hooks/useMeshFileMaintenance';
export { useCustomBins } from './hooks/useCustomBins';
export { showInDesigner } from './hooks/showInDesigner';
export {
  designItem,
  holdUnsavedEdit,
  inDesignOrder,
  isStoredOrGone,
  queueDesignWrite,
  settleDesignSaves,
  takeUnsavedEditOf,
} from './hooks/designSaveGate';
export { startTrayPlacement } from './hooks/usePlaceBinInLayout';
export {
  useDesignThumbnail,
  clearThumbnailCache,
  updateThumbnailCache,
} from './hooks/useDesignThumbnail';
export { useBinDefaults } from './hooks/useBinDefaults';
export type { UseBinDefaults } from './hooks/useBinDefaults';

// --- Utils ---
// Deep path on purpose: the ./utils barrel re-exports ./thumbnail, which imports
// the full three.js namespace for offscreen rendering. Pulling the barrel here
// would drag three core into every visit (this module loads at every app start).
// fileNaming and compartments are three-free.
export { generateFileName, placedFileName } from './utils/fileNaming';
export { exportSplitParts } from './utils/binParts';
export { designFootprint, isBinDesign, isLayoutPlaceableDesign } from './utils/designKind';
// Exposed for the layout 3D preview (shared/hooks/useLinkedDesignDividers) to
// derive compartment divider walls for bins linked to saved designs.
export { deriveWallSegments } from './utils/compartments';
export { toBuildable } from './utils/storableParams';
// Exposed for design-linking's layout→single-bin merge, which builds a
// CompartmentConfig from a set of layout bins and must keep the parallel
// `compartmentTexts` in lockstep with the renumbered cells.
export {
  compartmentHasTiltedBackWall,
  normalizeIdsWithRemap,
  remapCompartmentTexts,
} from '@/features/bin-designer/utils/compartments';
export { gridsForWalls } from '@/features/bin-designer/utils/compartmentSizePlan';
export {
  placedBuildProblem,
  validateBinParams,
  validateParamsCompartments,
} from './utils/validation';
export type { PlacedBuildProblem } from './utils/validation';
// Exposed for shared/hooks/useLabelPlateCounts, which counts the plates that the
// layout export makes.
export { designLabelPlates } from './utils/placedLabelPlates';

// Exposed for `shared/sync/` to wire into the sync engine without reaching
// into the feature's internal path.
export { designAdapter } from './sync/designAdapter';

// --- Components ---
// Intentionally NOT re-exported here. DesignerPage/ExampleGallery pull in the
// full three.js + drei + troika 3D stack. This barrel is statically imported by
// many eager modules (sync flows, design-linking hooks, SettingsModal) for its
// hooks/types/adapter; re-exporting the 3D components dragged that ~360 kB gzip
// chunk onto first paint. Consumers must deep-import them via their own paths so
// they stay behind lazy boundaries.

// --- Help modal integration ---
export { helpEntries } from './helpEntries';
