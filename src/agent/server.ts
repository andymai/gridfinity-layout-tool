export * from './contract';
// The browser loads the barrel above, so contract names that only the server needs are exported
// below. A name exported in both places hides the barrel's export without an error.
export { MARGIN_NOTE, runDrawerFit } from './tools/drawerFit';
export { runPlanLayout } from './tools/planLayout';
export { linkSavedDesigns, planForSave } from './tools/saveLayout';
export type { NoLipDesign } from './tools/saveLayout';
export { err, isOk, ok } from '@/core/result';
export type { Result } from '@/core/result';
export type { DesignId } from '@/core/types';
export { planDrawersData, planDrawersInput } from './contract/planDrawers';
export type { PlanDrawersData, PlanDrawersInput } from './contract/planDrawers';
export { runPlanDrawers } from './tools/planDrawers';
export type { PlanDrawersOutput } from './tools/planDrawers';
export { checkLayoutData, checkLayoutInput } from './contract/layoutFile';
export type { CheckLayoutData, CheckLayoutInput } from './contract/layoutFile';
export { runCheckLayout } from './tools/layoutFile';
export { runReadPhotoScan } from './tools/photoScan';
export { sketchSvg } from './tools/photoSketch';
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
export { readSavedLayoutInput } from './contract/reader';
export { listStoredLayouts, readStoredLayout } from './changes/storedLayouts';
export type { StoredLayout } from './changes/storedLayouts';
export { listStoredDesigns, readStoredDesign, storedDesignHeight } from './changes/storedDesigns';
export { folderRefs, listStoredFolders } from './changes/storedFolders';
export type { StoredFolder } from './changes/storedFolders';
export { formatFolderPath, listMyFoldersInput, myFoldersData } from './contract/folders';
export type { FolderRef } from './contract/folders';
export type { StoredDesign } from './changes/storedDesigns';
export { readStoredBaseplate } from './changes/storedBaseplate';
// The same list as BASEPLATE_KEYS, from a module that keeps the change engine out of the bundle.
export { BASEPLATE_PARAMS_KEYS } from '@/shared/schema/baseplateKeys';
export { REFUSED_DESIGN_PATHS } from './changes/designChanges';
export { readSavedBaseplateInput, readSavedDesignInput } from './contract/designReader';
export {
  FIND_BUILD_CAUSE,
  findBuildCauseData,
  findBuildCauseInput,
  formatFindBuildCause,
} from './contract/buildCause';
export type { FindBuildCauseData } from './contract/buildCause';
export { ASK_AI_QUESTION_MAX } from '@/shared/askAi/questionMax';
export { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE_PX } from '@/shared/photo/downscalePhoto';
export { jpegSize } from '@/shared/photo/jpegMetadata';
export {
  TRACE_GRID,
  TRACE_MAX_HOLES,
  TRACE_MAX_TOOLS,
  readModelTrace,
} from '@/shared/photo/modelTrace';
export type { ModelTrace } from '@/shared/photo/modelTrace';
export { runBinSizeFor, runPrintEstimate, runPrinterBed, runSplitPlan } from './tools/calculators';
export { savedLayoutData } from './contract/results';
export { savedDesignData } from './contract/designBin';
export { DESIGN_BINS_MAX, designBinsData, designBinsInput } from './contract/designBins';
export type { DesignBinsData, DesignBinsInput } from './contract/designBins';
export { runDesignBins } from './tools/designBins';
export type { DesignBinsOutput } from './tools/designBins';
export { optionalDesignSettings, runDesignBin } from './tools/designBin';
export { PARTS_BIN_TEXT } from './contract/partsBinText';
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
export { designsOfLowBins, lowersBins, prepareLayoutProposal } from './changes/layoutProposal';
export type { DesignHeights, RefusalWords } from './changes/layoutProposal';
export {
  appliedChangesData,
  describeVersion,
  formatVersions,
  listVersionsInput,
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
export { runBaseplateSetup } from './tools/baseplateSetup';
export { askFactsSchema } from './contract/askFacts';
export { isPrepareFailure } from './contract/prepareFailure';
export type { AskFacts } from './contract/askFacts';
