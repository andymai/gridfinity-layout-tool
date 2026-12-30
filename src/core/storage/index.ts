/**
 * Storage Layer - Public API
 *
 * This module provides the unified interface for all storage operations.
 * Import from this module instead of individual service files.
 *
 * Organization:
 * - Atomic Operations: saveLayoutWithMetadata, createLayoutEntry, etc. (PREFERRED)
 * - Layout CRUD: saveLayoutAsync, loadLayoutAsync, etc. (legacy, use atomic ops instead)
 * - Library: saveLibrary, loadLibrary, initializeLayoutLibrary
 * - Import/Export: exportLayoutJSON, importLayoutJSON, exportPrintListTSV
 * - URL Sharing: encodeLayoutForURL, getCloudShareIdFromURL, etc.
 * - Utilities: copyToClipboard, downloadLayoutAsFile
 * - Migration: isMigrationNeeded, migrateAllLayoutsToIndexedDB
 */

// These functions provide atomic layout + library saves.
// Use these instead of separate saveLayout + updateEntry + saveLibrary calls.
export {
  saveLayoutWithMetadata,
  createLayoutEntry,
  deleteLayoutWithEntry,
  duplicateLayoutEntry,
  switchActiveLayout,
  saveLibraryOverStored,
  changeStoredLibrary,
  savePulledLayout,
  renameLayoutEntry,
  computePreview,
} from './LayoutManager';
export type {
  SaveLayoutOptions,
  SaveResult,
  CreateLayoutOptions,
  CreateResult,
  SwitchResult,
  DeleteResult,
  DuplicateResult,
  RenameResult,
} from './LayoutManager';

export { holdShare, withHeldShares } from './heldShares';

// Consider using atomic operations above instead for automatic library sync.
export { saveLayoutAsync, loadLayoutAsync } from './LayoutService';

// Use these when you need explicit error handling with Result types
export { loadLayoutResult } from './LayoutService';

// Use only during app startup when async is not available
export { saveLayoutSync, loadLayoutSync, deleteLayoutSync } from './LayoutService';

export { isUntouchedStartingLayout } from './startingLayout';

export { isAsLastRestored } from '@/core/storage/restoredDesigns';

export {
  saveLibrary,
  loadLibrary,
  loadLibraryAsync,
  initializeLayoutLibrary,
  wasLibrarySeededThisLoad,
  reconcileLibraryAsync,
  getLayoutStorageKey,
  getStorageUsage,
  migrateFromLegacyStorage,
} from './LayoutService';

export {
  exportLayoutJSON,
  exportLayoutJSONWithDesigns,
  importLayoutJSON,
  restoreEmbeddedDesigns,
  restoreSharedDesigns,
  collectLinkedDesigns,
  type LinkedDesignExport,
  type LayoutImport,
  type LinkProblem,
  exportPrintListTSV,
  type PrintListTSVMeta,
} from './ShareService';

export {
  exportAllLayouts,
  downloadArchive,
  importArchive,
  parseArchive,
  isArchiveFormat,
} from './BulkArchiveService';
export type {
  LayoutArchive,
  ImportArchiveResult,
  ExportProgress,
  ExportResult,
} from './BulkArchiveService';

export {
  encodeLayoutForURL,
  decodeLayoutFromURL,
  generateShareableURL,
  getSharedLayoutFromURL,
  getPlanLinkFromURL,
  getShareLinkFromURL,
  getLayoutLinkFromURL,
  clearSharedLayoutFromURL,
  getCloudShareIdFromURL,
  isShareURL,
  clearCloudShareFromURL,
} from './shareUrl';

export { copyToClipboard, downloadLayoutAsFile } from './utils';

export { saveSharedWithMe, loadSharedWithMe, clearSharedWithMe } from './SharedWithMeService';

export {
  isMigrationNeeded,
  migrateAllLayoutsToIndexedDB,
  migrateLayoutToIndexedDB,
  clearMigrationFlag,
} from './migration';

export {
  createSnapshot,
  loadSnapshots,
  restoreSnapshot,
  deleteSnapshot as deleteSnapshotById,
  deleteSnapshotsForLayout,
  updateSnapshotLabel,
} from './SnapshotService';

export { deleteLayoutToRestore, restoreLayout } from './deletedLayout';
export type { LayoutCopy } from './deletedLayout';
export { forgetUnmadeDelete, isUnmadeDelete, noteUnmadeDelete } from '@/core/storage/unmadeDeletes';

export { runLocalStorageMigrations } from './localStorageMigrations';

export {
  clearAllAppData,
  clearLayoutDatabases,
  clearPersonalEntries,
  clearStoredLayouts,
  deleteChatHistory,
  finishClear,
  runDataClear,
  throwIfFailed,
} from './clearAppData';

export { cleanupLocalStorageBackups } from './localStorageCleanup';
export type { CleanupStats } from './localStorageCleanup';

export { createDbAccessor, isReportedStorageError } from '@/core/storage/backends/openSingleton';
export type { DbAccessor, DbAccessorOptions } from './backends/openSingleton';

export { getStorageBackend, resetStorageBackendCache } from './backend';

// Folder tree over the library index (pure; the hook in shared/ persists)
export {
  childFolders,
  createFolder,
  deleteFolder,
  entriesInFolder,
  entryFolderId,
  folderById,
  folderKind,
  folderPath,
  generateFolderId,
  isDescendantFolder,
  liftContents,
  moveFolder,
  renameFolder,
  setEntryFolder,
  setFolderKind,
  wouldLoop,
} from './libraryFolders';

// Reads for pages outside the app, such as the docs. They never write.
export { printerSettingsFrom, readLayout, readLibraryIndex, readPrinterSettings } from './readOnly';
export type { PrinterSettings } from './readOnly';
