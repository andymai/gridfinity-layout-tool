import type { CheckFinding } from '@/agent/contract';
import { BREAKPOINTS } from '@/core/constants';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { CheckUnavailable } from '@/features/ask-ai/adapter';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { BinParams } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { checkLidCompatibility } from '@/features/bin-designer/utils/lidCompatibility';
import { isPartialMask } from '@/shared/utils/cellMask';
import { validateBinParams } from '@/features/bin-designer/utils/validation';
import { getAllFeatureStatuses } from '@/shared/constraints/engine';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { slantedBinFitsBed } from '@/shared/utils/slantPlan';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import type * as CutoutChanges from './cutoutChanges';
import { holdPocketOutlines, pocketFindings } from './pocketFindings';
import type * as DesignerChanges from './designerChanges';

// The design changes load with the first one, so Bins loads without them.
let changes: typeof DesignerChanges | null = null;
const loadChanges = async (): Promise<typeof DesignerChanges> =>
  (changes ??= await import('./designerChanges'));
let cutouts: typeof CutoutChanges | null = null;
const loadCutouts = async (): Promise<typeof CutoutChanges> =>
  (cutouts ??= await import('./cutoutChanges'));

const isPockets = (data: unknown): boolean => (data as DesignCallData | null)?.pockets === true;

// The contract's name, written out: importing it would load its schemas with Bins.
export const PROPOSE_CUTOUT_CHANGES = 'propose_cutout_changes';
// A clear that comes before the code loads cancels the preview that waits for it.
let previewToken = 0;

const SAFE_KEY = /[^A-Za-z0-9_.-]/g;

/**
 * The designer's own checks of the open bin: its ranges, features that the
 * other settings rule out, the lid when it has one, and the fit on the bed.
 */
export function checkDesign(params: BinParams): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const valid = validateBinParams(params);
  if (!isOk(valid)) {
    const key = (valid.error.field ?? valid.error.code).replace(SAFE_KEY, '').slice(0, 64);
    findings.push({ code: 'sizeOutOfRange', severity: 'problem', ...(key ? { key } : {}) });
  }
  for (const status of getAllFeatureStatuses(params).values()) {
    if (status.enabled && !status.available) {
      findings.push({ code: 'featureUnavailable', severity: 'warning', key: status.feature });
    }
  }
  if (params.lid.enabled) {
    for (const issue of checkLidCompatibility(params)) {
      findings.push({
        code: 'lidIssue',
        severity: issue.severity === 'blocker' ? 'problem' : 'warning',
        key: issue.id,
      });
    }
  }
  // The bin prints on the open layout's bed, as the designer's own split does.
  const { layout } = useLayoutStore.getState();
  const bedWidth = layout.printBedSize;
  const bedDepth = layout.printBedDepth ?? layout.printBedSize;
  const fit = binBedFit(params, bedWidth, bedDepth);
  if (!slantedBinFitsBed(params, bedWidth, bedDepth) || fit.keptWhole) {
    findings.push({ code: 'partOverBed', severity: 'problem', mm: bedWidth });
  } else if (binNeedsSplit(params, fit)) {
    findings.push({ code: 'needsSplit', severity: 'warning', mm: bedWidth });
  }
  return findings.slice(0, 30);
}

/** The part of the bin designer on screen, as the page value that the server words. */
export function designerPlace(
  state: Pick<DesignerState, 'params' | 'ui'>,
  desktop = window.innerWidth >= BREAKPOINTS.LG
): string {
  const { ui, params } = state;
  // As DesignerPage decides: the editor shows on a desktop, for a lid or for a
  // solid bin. Below that width the page shows the settings and a banner.
  if (desktop && ui.cutoutEditorOpen && (ui.cutoutTarget === 'lid' || params.style === 'solid')) {
    return ui.cutoutTarget === 'lid' ? 'app/designer/cutouts/lid' : 'app/designer/cutouts';
  }
  return `app/designer/${ui.activeCategory}`;
}

export const designerAdapter: AskAiAdapter = {
  place: () => designerPlace(useDesignerStore.getState()),
  prepareChange: async (call) =>
    call.name === PROPOSE_CUTOUT_CHANGES
      ? (await loadCutouts()).prepareCutoutCall(call)
      : (await loadChanges()).prepareDesignCall(call),
  applyChange: async (call, mutations) =>
    isPockets(call.data)
      ? (await loadCutouts()).applyCutoutCall(call)
      : (await loadChanges()).applyDesignCall(call, mutations),
  preview: (call) => {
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
    const release = await holdPocketOutlines(first.params);
    try {
      // The design as it is once the outlines load.
      const state = useDesignerStore.getState();
      if (state.itemKind !== 'bin') throw new CheckUnavailable();
      return [...checkDesign(state.params), ...pocketFindings(state.params)].slice(0, 30);
    } finally {
      release();
    }
  },
  openDesign: () => {
    const state = useDesignerStore.getState();
    if (state.itemKind !== 'bin') return { id: state.currentDesignId, name: state.designName };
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
    };
  },
};
