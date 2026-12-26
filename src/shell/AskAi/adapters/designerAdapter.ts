import type { StarterId } from '@/agent/contract/askFacts';
import { BREAKPOINTS } from '@/core/constants';
import { CheckUnavailable, registerDesignOnScreen } from '@/features/ask-ai/adapter';
import type { AskAiAdapter, AskAiSituation } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import {
  customShapeGate,
  firstDividerLock,
  labelTabsLock,
  scoopLock,
} from '@/features/bin-designer/utils/controlLocks';
import { cutoutEditorShows } from '@/features/bin-designer/utils/cutoutEditorShows';
import { getEnglishText } from '@/i18n';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import {
  designerStartupOver,
  onDesignerStartupEnd,
} from '@/features/bin-designer/utils/designerStartup';
import { getFeatureStatus } from '@/shared/constraints';
import type { FeatureKey } from '@/shared/constraints';
import { isPartialMask } from '@/shared/utils/cellMask';
import { useLayoutStore } from '@/core/store';
import { useSettingsStore } from '@/core/store/settings';
import type { AskedPart } from '@/shared/askAi/askAiEntry';
import { cutoutOnScreen, cutoutScreenOf } from './cutoutScreen';
import { designOnScreen, designScreenOf, selectedPocketsOf } from './designScreen';
import { followStores, subjectOf } from './situationSource';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import type * as AppliedBuild from './appliedBuild';
import type * as CutoutChanges from './cutoutChanges';
import type * as DesignCheck from './designCheck';
import type * as CopySettings from './copySettingsCall';
import type * as DesignExport from './designExport';
import type * as DesignerChanges from './designerChanges';

const nozzleSizeMm = (): number => useSettingsStore.getState().settings.printSettings.nozzleSizeMm;

// The design changes load with the first one, so Bins loads without them.
let changes: typeof DesignerChanges | null = null;
const loadChanges = async (): Promise<typeof DesignerChanges> =>
  (changes ??= await import('./designerChanges'));
let cutouts: typeof CutoutChanges | null = null;
const loadCutouts = async (): Promise<typeof CutoutChanges> =>
  (cutouts ??= await import('./cutoutChanges'));
const loadCheck = (): Promise<typeof DesignCheck> => import('./designCheck');
const loadBuild = (): Promise<typeof AppliedBuild> => import('./appliedBuild');
const loadExport = (): Promise<typeof DesignExport> => import('./designExport');
const loadCopy = (): Promise<typeof CopySettings> => import('./copySettingsCall');

const isPockets = (data: unknown): boolean => (data as DesignCallData | null)?.pockets === true;
const toolOf = (data: unknown): unknown => (data as { tool?: unknown } | null)?.tool;
const isExport = (data: unknown): boolean => toolOf(data) === 'export';
const isCopy = (data: unknown): boolean => toolOf(data) === 'copySettings';

// The contract's name, written out: importing it would load its schemas with Bins.
export const PROPOSE_CUTOUT_CHANGES = 'propose_cutout_changes';
export const OPEN_EXPORT = 'open_export';
export const OPEN_COPY_SETTINGS = 'open_copy_settings';
// A clear that comes before the code loads cancels the preview that waits for it.
let previewToken = 0;

/** The part of the bin designer on screen, as the page value that the server words. */
export function designerPlace(
  state: Pick<DesignerState, 'params' | 'ui'>,
  desktop = window.innerWidth >= BREAKPOINTS.LG
): string {
  const { ui } = state;
  // Below the desktop width the page shows the settings and a banner.
  if (desktop && cutoutEditorShows(state)) {
    return ui.cutoutTarget === 'bin'
      ? 'app/designer/cutouts'
      : `app/designer/cutouts/${ui.cutoutTarget}`;
  }
  return ui.activeCategory ? `app/designer/${ui.activeCategory}` : 'app/designer';
}

function designerFits(id: StarterId, params: BinParams): boolean {
  // The constraint engine knows no custom shape and no height, so the panel's own locks decide.
  const canAdd = (feature: FeatureKey, lock: string | undefined): boolean =>
    lock === undefined && !getFeatureStatus(params, feature).enabled;
  const shape = customShapeGate(params, getEnglishText);
  const isCut = ({ finger }: Cutout): boolean => finger !== undefined;
  switch (id) {
    case 'scoop':
      return canAdd('scoop', shape ?? scoopLock(params, getEnglishText));
    case 'compartments':
      return canAdd('compartments', shape ?? firstDividerLock(params, getEnglishText));
    case 'labelTab':
      return canAdd('label', shape ?? labelTabsLock(params, getEnglishText));
    case 'toolSet':
      return params.base.solid && params.cutouts.length === 0;
    case 'fingerAccess':
      return !params.cutouts.some(isCut);
    case 'spacePockets':
      return params.cutouts.filter((cutout) => !isCut(cutout)).length > 2;
    default:
      return true;
  }
}

function hasPockets(): boolean {
  const { itemKind, params } = useDesignerStore.getState();
  return itemKind === 'bin' && params.base.solid && params.cutouts.length > 0;
}

function designerSituation(): AskAiSituation {
  const { itemKind, generation, wasmStatus } = useDesignerStore.getState();
  if (itemKind !== 'bin') return 'other';
  // An engine that did not load fails each bin, so no setting of this bin is the cause.
  const engineDown =
    wasmStatus === 'loading' || wasmStatus === 'unsupported' || wasmStatus === 'error';
  if (generation.status === 'error' && !engineDown) return 'failed';
  return hasPockets() ? 'pockets' : 'default';
}

const NEVER_STARTED_MS = 20_000;

/**
 * A designer that opens for the first time loads its design after it mounts,
 * and that load ends a preview and names another design than a change
 * prepared before it. So the wait ends with that load, however slow, with a
 * design open or with none. The time limit is only for a designer that never
 * starts its load, such as one whose code did not arrive.
 */
function designerSettled(): Promise<void> {
  if (useDesignerStore.getState().currentDesignId !== null || designerStartupOver()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const stops: (() => void)[] = [];
    const done = (): void => {
      for (const stop of stops.splice(0)) stop();
      resolve();
    };
    const timer = setTimeout(done, NEVER_STARTED_MS);
    stops.push(
      () => clearTimeout(timer),
      useDesignerStore.subscribe((state) => {
        if (state.currentDesignId !== null) done();
      }),
      onDesignerStartupEnd(done)
    );
  });
}

registerDesignOnScreen({
  subscribe: (listener) => useDesignerStore.subscribe(listener),
  shows: (design) => {
    const state = useDesignerStore.getState();
    if (state.itemKind !== 'bin') return false;
    // A saved design keeps its id when it opens again; an unsaved one is only its session.
    return design.designId !== null
      ? state.currentDesignId === design.designId
      : state.currentDesignId === null && state.designSession === design.session;
  },
  inSession: (session) => {
    const { itemKind, designSession } = useDesignerStore.getState();
    return itemKind === 'bin' && designSession === session;
  },
});

/** The state with the part that a question was asked at in place of the one that is selected now. */
function withPartOf({ session, key }: AskedPart, state: DesignerState): DesignerState {
  const isOther = session !== state.designSession;
  return { ...state, ui: { ...state.ui, selectedPartKey: isOther ? null : key } };
}

export const designerAdapter: AskAiAdapter = {
  place: () => designerPlace(useDesignerStore.getState()),
  settled: designerSettled,
  situation: {
    subscribe: followStores(useDesignerStore, useLayoutStore),
    get: designerSituation,
    subject: subjectOf(() => {
      const { printBedSize, printBedDepth } = useLayoutStore.getState().layout;
      const { params, ui } = useDesignerStore.getState();
      return [params, ui.halfGridMode, printBedSize, printBedDepth];
    }),
    fits: (id) => designerFits(id, useDesignerStore.getState().params),
  },
  prepareChange: async (call) =>
    call.name === OPEN_EXPORT
      ? (await loadExport()).prepareExportCall(call)
      : call.name === OPEN_COPY_SETTINGS
        ? (await loadCopy()).prepareCopySettingsCall(call)
        : call.name === PROPOSE_CUTOUT_CHANGES
          ? (await loadCutouts()).prepareCutoutCall(call)
          : (await loadChanges()).prepareDesignCall(call),
  // The chat takes each build after the Apply (`appliedBuild`).
  applyChange: async (call, mutations, signal) =>
    isExport(call.data)
      ? (await loadExport()).applyExportCall(call, signal)
      : isCopy(call.data)
        ? (await loadCopy()).applyCopySettingsCall(call, signal)
        : isPockets(call.data)
          ? (await loadCutouts()).applyCutoutCall(call, true, signal)
          : (await loadChanges()).applyDesignCall(call, mutations, true, signal),
  appliedBuild: async (call, signal) => (await loadBuild()).waitForAppliedBuild(call.id, signal),
  preview: (call) => {
    // An export or copy card opens a window at its button and shows nothing before.
    if (isExport(call.data) || isCopy(call.data)) return;
    const token = ++previewToken;
    if (isPockets(call.data)) {
      void loadCutouts().then((loaded) => {
        if (token === previewToken) loaded.previewCutoutCall(call);
      });
      return;
    }
    void loadChanges().then((loaded) => {
      if (token === previewToken) loaded.previewDesignCall(call);
    });
  },
  clearPreview: () => {
    previewToken++;
    cutouts?.clearCutoutCallPreview();
    changes?.clearDesignCallPreview();
  },
  check: async () => {
    const first = useDesignerStore.getState();
    if (first.itemKind !== 'bin') throw new CheckUnavailable();
    const { checkDesignFindings } = await loadCheck();
    return checkDesignFindings(first.params, () => {
      const state = useDesignerStore.getState();
      if (state.itemKind !== 'bin') throw new CheckUnavailable();
      return state.params;
    });
  },
  packsSmaller: async () => hasPockets() && (await loadChanges()).packsSmaller(),
  openDesign: (askedAt) => {
    const live = useDesignerStore.getState();
    const state = askedAt ? withPartOf(askedAt, live) : live;
    if (state.itemKind !== 'bin') {
      return {
        id: state.currentDesignId,
        name: state.designName,
        kind: state.itemKind,
        envelope: state.envelope,
        structure: state.structure,
      };
    }
    const { innerW, innerD } = cutoutInterior(state.params);
    return {
      id: state.currentDesignId,
      name: state.designName,
      params: state.params,
      board: {
        width: innerW,
        depth: innerD,
        shaped: isPartialMask(state.params.cellMask),
        // The generator fills the body on `base.solid`, not on the style.
        solid: state.params.base.solid,
      },
      screen: designScreenOf(state, nozzleSizeMm()),
      selectedPockets: selectedPocketsOf(state),
      pocketScreen: cutoutScreenOf(state.params, designerPlace(state)),
      findCause: async (signal) => (await import('./buildCauseRead')).readBuildCause(signal),
      seePreview: async (view) => (await import('./previewShot')).takePreviewShot(view),
    };
  },
  onScreen: () => {
    const state = useDesignerStore.getState();
    if (state.itemKind !== 'bin') return undefined;
    return (
      designOnScreen(state, nozzleSizeMm()) ??
      cutoutOnScreen(cutoutScreenOf(state.params, designerPlace(state)))
    );
  },
};
