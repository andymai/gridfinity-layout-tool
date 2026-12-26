export { drawerFitInput } from './contract/drawerFit';
export type { DrawerFitInput } from './contract/drawerFit';
export type { DrawerFitOutput, PlanLayoutOutput, ToolContext, ToolOutput } from './contract/tool';
export { MARGIN_NOTE, runDrawerFit } from './tools/drawerFit';
export { mcpPlanLayoutInput, planLayoutInput, publicPlanLayoutInput } from './contract/planLayout';
export type { PlanLayoutInput, PlanView } from './contract/planLayout';
export { runPlanLayout } from './tools/planLayout';
export { linkSavedDesigns, planForSave } from './tools/saveLayout';
export type { NoLipDesign } from './tools/saveLayout';
export { err, isOk, ok } from '@/core/result';
export type { Result } from '@/core/result';
export { planDrawersData, planDrawersInput } from './contract/planDrawers';
export type { PlanDrawersData, PlanDrawersInput } from './contract/planDrawers';
export { runPlanDrawers } from './tools/planDrawers';
export type { PlanDrawersOutput } from './tools/planDrawers';
export { checkLayoutData, checkLayoutInput } from './contract/layoutFile';
export type { CheckLayoutData, CheckLayoutInput } from './contract/layoutFile';
export { runCheckLayout } from './tools/layoutFile';
export {
  PHOTO_SCAN_LIMITS,
  READ_PHOTO_SCAN_DESCRIPTION,
  START_PHOTO_SCAN_DESCRIPTION,
  START_PHOTO_UPLOAD_DESCRIPTION,
  readPhotoScanData,
  readPhotoScanInput,
  startPhotoScanData,
  startPhotoScanInput,
  startPhotoUploadData,
  startPhotoUploadInput,
} from './contract/photoScan';
export type { PageStep } from './contract/photoScan';
export { runReadPhotoScan } from './tools/photoScan';
export type { StoredPhotoScan } from './tools/photoScan';
export {
  SAVE_CUTOUTS_DESCRIPTION,
  saveCutoutsInput,
  savedCutoutsData,
} from './contract/saveCutouts';
export { cutoutsForLibrary } from './tools/saveCutouts';
export type { LibraryCutouts } from './tools/saveCutouts';
export type { CheckLayoutOutput } from './tools/layoutFile';
export { PLAN_MAP_FONT, planMapSvg } from '@/shared/plan/planMapSvg';
export { PLAN_LINK_VERSION } from '@/shared/plan/planLink';
export {
  READER_LIMITS,
  READER_TOOL_NAMES,
  appReadMyLayoutData,
  formatMyLayouts,
  formatMySettings,
  formatReadMyLayout,
  listMyLayoutsInput,
  myLayoutsData,
  mySettingsData,
  readMyLayoutData,
  readMyLayoutInput,
  readMySettingsInput,
  readSavedLayoutInput,
} from './contract/reader';
export { listStoredLayouts, readStoredLayout } from './changes/storedLayouts';
export type { StoredLayout } from './changes/storedLayouts';
export { listStoredDesigns, readStoredDesign } from './changes/storedDesigns';
export { folderRefs, listStoredFolders } from './changes/storedFolders';
export type { StoredFolder } from './changes/storedFolders';
export { formatFolderPath, listMyFoldersInput, myFoldersData } from './contract/folders';
export type { FolderRef } from './contract/folders';
export type { StoredDesign } from './changes/storedDesigns';
export { readStoredBaseplate } from './changes/storedBaseplate';
// The same list as BASEPLATE_KEYS, from a module that keeps the change engine out of the bundle.
export { BASEPLATE_PARAMS_KEYS } from '@/shared/schema/baseplateKeys';
export { REFUSED_DESIGN_PATHS } from './changes/designChanges';
export type {
  AppReadMyLayoutData,
  MyLayoutData,
  MyLayoutsData,
  MySettingsData,
  ReadMyLayoutData,
  ReaderToolName,
} from './contract/reader';
export {
  DESIGN_READER_LIMITS,
  DESIGN_READER_TOOL_NAMES,
  appDesignsData,
  appReadMyDesignData,
  formatMyDesigns,
  formatReadMyBaseplate,
  formatReadMyDesign,
  listMyDesignsInput,
  myDesignsData,
  readMyBaseplateData,
  readMyBaseplateInput,
  readMyDesignData,
  readMyDesignInput,
  readSavedBaseplateInput,
  readSavedDesignInput,
} from './contract/designReader';
export type {
  AppDesignsData,
  AppReadMyDesignData,
  DesignReaderToolName,
  MyBaseplateData,
  MyDesignData,
  MyDesignsData,
  ReadMyBaseplateData,
  ReadMyDesignData,
} from './contract/designReader';
export {
  APPEARANCE_CHANGES_DECLINED,
  APPEARANCE_CHANGES_UNAVAILABLE,
  PROPOSE_APPEARANCE_CHANGES,
  formatProposeAppearanceChanges,
  proposeAppearanceChangesData,
  proposeAppearanceChangesInput,
} from './contract/appearanceChanges';
export type { ProposeAppearanceChangesData } from './contract/appearanceChanges';
export {
  RENAME_ITEM,
  RENAME_ITEM_DECLINED,
  RENAME_ITEM_UNAVAILABLE,
  formatRenameItem,
  renameItemData,
  renameItemsInput,
  RENAMES_MAX,
} from './contract/renameItem';
export type { RenameItemData } from './contract/renameItem';
export {
  MANAGE_ITEM,
  MANAGE_ITEM_DECLINED,
  MANAGE_ITEM_UNAVAILABLE,
  formatManageItem,
  manageItemData,
  manageItemInput,
} from './contract/manageItem';
export type { ManageItemData } from './contract/manageItem';
export {
  CREATE_BIN_DESIGNS,
  CREATE_BIN_DESIGNS_DECLINED,
  CREATE_BIN_DESIGNS_UNAVAILABLE,
  createBinDesignsData,
  createBinDesignsInput,
  formatCreateBinDesigns,
} from './contract/binDesigns';
export type { CreateBinDesignsData } from './contract/binDesigns';
export {
  SEND_REPORT,
  SEND_REPORT_DECLINED,
  SEND_REPORT_UNAVAILABLE,
  formatSendReport,
  sendReportData,
  sendReportInput,
} from './contract/sendReport';
export type { Report, SendReportData } from './contract/sendReport';
export {
  OPEN_EXPORT,
  OPEN_EXPORT_DECLINED,
  OPEN_EXPORT_UNAVAILABLE,
  formatOpenExport,
  openExportData,
  openExportInput,
} from './contract/openExport';
export type { OpenExportData } from './contract/openExport';
export {
  OPEN_COPY_SETTINGS,
  OPEN_COPY_SETTINGS_DECLINED,
  OPEN_COPY_SETTINGS_UNAVAILABLE,
  formatOpenCopySettings,
  openCopySettingsData,
  openCopySettingsInput,
} from './contract/openCopySettings';
export type { OpenCopySettingsData } from './contract/openCopySettings';
export {
  PICTURE_MAX_BYTES,
  PICTURE_MAX_EDGE_PX,
  PICTURES_PER_QUESTION,
  SEE_PREVIEW,
  SEE_PREVIEW_DECLINED,
  SEE_PREVIEW_UNAVAILABLE,
  formatSeePreview,
  seePreviewData,
  seePreviewInput,
} from './contract/previewPicture';
export type { SeePreviewData } from './contract/previewPicture';
export {
  SEE_PHOTO,
  SEE_PHOTO_UNAVAILABLE,
  formatSeePhoto,
  seePhotoData,
  seePhotoInput,
} from './contract/photoPicture';
export type { SeePhotoData } from './contract/photoPicture';
export {
  SEE_LAYOUT,
  SEE_LAYOUT_DECLINED,
  SEE_LAYOUT_UNAVAILABLE,
  formatSeeLayout,
  seeLayoutData,
  seeLayoutInput,
} from './contract/layoutPicture';
export type { SeeLayoutData } from './contract/layoutPicture';
export {
  BASEPLATE_CHANGES_DECLINED,
  BASEPLATE_CHANGES_UNAVAILABLE,
  PROPOSE_BASEPLATE_CHANGES,
  formatProposeBaseplateChanges,
  proposeBaseplateChangesData,
  proposeBaseplateChangesInput,
} from './contract/baseplateChanges';
export type {
  ProposeBaseplateChangesData,
  WholeCellGrid,
  ProposeBaseplateChangesInput,
  SettingChange,
} from './contract/baseplateChanges';
export { CHECK_LIMITS, changeFinding, checkRules, formatChangeFindings } from './contract/checks';
export type { ChangeFinding, CheckFinding } from './contract/checks';
export {
  DESIGN_CHANGES_DECLINED,
  DESIGN_CHANGES_UNAVAILABLE,
  PROPOSE_DESIGN_CHANGES,
  DESIGN_TEXT_PATHS,
  formatProposeDesignChanges,
  proposeDesignChangesData,
  proposeDesignChangesInput,
} from './contract/designChanges';
export type { ProposeDesignChangesData, ProposeDesignChangesInput } from './contract/designChanges';
export {
  CUTOUT_CHANGES_DECLINED,
  CUTOUT_CHANGES_UNAVAILABLE,
  OWN_CALL_HEADS,
  POCKET_HEADS,
  POCKET_OPTIONS,
  PROPOSE_CUTOUT_CHANGES,
  formatProposeCutoutChanges,
  newPathPocket,
  newPocket,
  proposeCutoutChangesData,
  proposeCutoutChangesInput,
} from './contract/cutoutChanges';
export type { ProposeCutoutChangesData, ProposeCutoutChangesInput } from './contract/cutoutChanges';
export {
  formatReadMyCutouts,
  readMyCutoutsData,
  readMyCutoutsInput,
} from './contract/cutoutReader';
export type { MyCutoutsData, PocketSummary, ReadMyCutoutsData } from './contract/cutoutReader';
export {
  FIND_BUILD_CAUSE,
  findBuildCauseData,
  findBuildCauseInput,
  formatFindBuildCause,
} from './contract/buildCause';
export type { FindBuildCauseData } from './contract/buildCause';
export {
  READ_PHOTO_OUTLINES,
  formatReadPhotoOutlines,
  photoScaleFacts,
  readPhotoOutlinesData,
  readPhotoOutlinesInput,
} from './contract/photoOutlines';
export type { PhotoScaleFacts, ReadPhotoOutlinesData } from './contract/photoOutlines';
export {
  binSizeForInput,
  printEstimateInput,
  printerBedInput,
  splitPlanInput,
} from './contract/calculators';
export { askCommand } from './contract/commands';
export { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE_PX } from '@/shared/photo/downscalePhoto';
export { jpegSize } from '@/shared/photo/jpegMetadata';
export type { AskCommand, CheckCommand, PlanCommand } from './contract/commands';
export type {
  BinSizeForInput,
  PrintEstimateInput,
  PrinterBedInput,
  SplitPlanInput,
} from './contract/calculators';
export { runBinSizeFor, runPrintEstimate, runPrinterBed, runSplitPlan } from './tools/calculators';
export {
  CHANGES_DECLINED,
  CHANGES_UNAVAILABLE,
  PROPOSE_CHANGES,
  formatProposeChanges,
  proposeChangesData,
  proposeChangesInput,
  publicProposeChangesInput,
} from './contract/changes';
export type { ProposeChangesData, ProposeChangesInput } from './contract/changes';
export {
  binSizeForData,
  drawerFitData,
  planLayoutData,
  savedLayoutData,
  printEstimateData,
  splitPlanData,
} from './contract/results';
export type {
  BinSizeForData,
  DrawerFitData,
  PlanLayoutData,
  PrintEstimateData,
  SplitPlanData,
} from './contract/results';
export { designBinData, designBinInput, savedDesignData } from './contract/designBin';
export { DESIGN_BINS_MAX, designBinsData, designBinsInput } from './contract/designBins';
export type { DesignBinsData, DesignBinsInput } from './contract/designBins';
export { runDesignBins } from './tools/designBins';
export type { DesignBinsOutput } from './tools/designBins';
export type { DesignBinData, DesignBinInput } from './contract/designBin';
export { runDesignBin } from './tools/designBin';
export {
  PROPOSAL_LIMITS,
  describeProposal,
  formatProposals,
  listProposalsInput,
  mcpProposeChangesInput,
  mcpProposeDesignChangesInput,
  proposalsData,
  proposedChangesData,
  storedProposal,
} from './contract/proposals';
export type { StoredProposal } from './contract/proposals';
export { prepareLayoutProposal } from './changes/layoutProposal';
export type { RefusalWords } from './changes/layoutProposal';
export {
  appliedChangesData,
  describeVersion,
  formatVersions,
  listVersionsInput,
  renameItemInput,
  deleteLayoutInput,
  MAKER_IN_APP,
  appVersionOf,
  moveLayoutInput,
  movedLayoutData,
  restoredVersionData,
  restoreVersionInput,
  tagDesignInput,
  taggedDesignData,
  versionMoment,
  versionsData,
} from './contract/edits';
export { prepareDesignProposal } from './tools/designProposal';
export { baseplateSetupData, baseplateSetupInput } from './contract/baseplateSetup';
export type { BaseplateSetupData, BaseplateSetupInput } from './contract/baseplateSetup';
export { runBaseplateSetup } from './tools/baseplateSetup';
export { FEEDBACK_NOTE_MAX, FEEDBACK_REASONS } from './contract/feedback';
export { askFactsSchema } from './contract/askFacts';
export type { AskFacts } from './contract/askFacts';
export { onScreen } from './contract/onScreen';
export type { OnScreen } from './contract/onScreen';
export type { FeedbackDetail, FeedbackReason } from './contract/feedback';
export { holdsOwnCallOps, packCallFor } from './contract/ownCallOps';
