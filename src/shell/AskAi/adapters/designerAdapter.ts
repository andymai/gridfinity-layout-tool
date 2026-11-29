import type { CheckFinding } from '@/agent/contract';
import { BREAKPOINTS } from '@/core/constants';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { CheckUnavailable, registerChangeOwner } from '@/features/ask-ai/adapter';
import { isDesignCall } from '@/features/ask-ai/utils/designCalls';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { BinParams } from '@/features/bin-designer/types';
import { checkLidCompatibility } from '@/features/bin-designer/utils/lidCompatibility';
import { validateBinParams } from '@/features/bin-designer/utils/validation';
import { getAllFeatureStatuses } from '@/shared/constraints/engine';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { slantedBinFitsBed } from '@/shared/utils/slantPlan';
import {
  applyDesignCall,
  clearDesignCallPreview,
  designOwner,
  prepareDesignCall,
  previewDesignCall,
} from './designerChanges';

registerChangeOwner('design', designOwner);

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
  prepareChange: (call) => prepareDesignCall(call),
  applyChange: (call, mutations) => applyDesignCall(call, mutations),
  preview: (call) => {
    if (isDesignCall(call)) previewDesignCall(call);
  },
  clearPreview: () => clearDesignCallPreview(),
  check: () => {
    const state = useDesignerStore.getState();
    if (state.itemKind !== 'bin') return Promise.reject(new CheckUnavailable());
    return Promise.resolve(checkDesign(state.params));
  },
  openDesign: () => {
    const state = useDesignerStore.getState();
    return {
      id: state.currentDesignId,
      name: state.designName,
      ...(state.itemKind === 'bin' ? { params: state.params } : {}),
    };
  },
};
