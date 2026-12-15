import { DESIGN_SCREEN_LIMITS } from '@/agent/contract/designScreenLimits';
import type { DesignScreen, DesignWarning, LockedFeature } from '@/agent/contract/designScreen';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import { getStaticTranslation } from '@/i18n';
import { getAllFeatureStatuses } from '@/shared/constraints/engine';
import { minPrintableStemMm } from '@/shared/utils/typePlan';

type ScreenState = Pick<DesignerState, 'params' | 'generation' | 'wasmStatus'>;

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * The build's warnings, as the panels show them: a caption that drops, strokes
 * finer than the nozzle prints, and plates that the preview leaves out.
 */
function buildWarnings(state: ScreenState, nozzleSizeMm: number): DesignWarning[] {
  const mesh = state.generation.mesh;
  if (mesh === null) return [];
  // One warning of each other kind at most, so they come before the caption list that the cap cuts.
  const warnings: DesignWarning[] = [];
  const stem = mesh.typeStem;
  const printable = minPrintableStemMm(nozzleSizeMm);
  if (stem !== undefined && stem.minStemMm < printable) {
    warnings.push({
      code: 'thinStrokes',
      minStemMm: stem.minStemMm,
      printableStemMm: printable,
      fontSizeMm: stem.fontSizeMm,
      atRoom: stem.atRoom === true,
    });
  }
  const plates = mesh.labelPlates;
  if (plates !== undefined && plates.omittedCount > 0) {
    const shown = plates.plates.length;
    warnings.push({ code: 'platesNotPreviewed', shown, total: shown + plates.omittedCount });
  }
  for (const o of mesh.labelTextOverflow ?? []) {
    warnings.push({
      code: 'captionDropped',
      scope: o.scope,
      index: o.index,
      tooShort: o.tooShort === true,
      fitsAtDepthMm: o.fitsAtDepthMm ?? null,
    });
  }
  return warnings;
}

function lockedFeatures(state: ScreenState): LockedFeature[] {
  const locked: LockedFeature[] = [];
  for (const status of getAllFeatureStatuses(state.params).values()) {
    if (status.available) continue;
    locked.push({
      feature: clip(status.feature, DESIGN_SCREEN_LIMITS.KEY),
      reason: clip(
        status.reason === undefined ? '' : getStaticTranslation(status.reason),
        DESIGN_SCREEN_LIMITS.REASON
      ),
      blockedBy: status.conflicts
        .slice(0, DESIGN_SCREEN_LIMITS.BLOCKERS)
        .map((key) => clip(key, DESIGN_SCREEN_LIMITS.KEY)),
      enabled: status.enabled,
    });
  }
  // The features that the settings turn on come first: the panel would not have let them on.
  locked.sort((a, b) => Number(b.enabled) - Number(a.enabled));
  return locked.slice(0, DESIGN_SCREEN_LIMITS.LOCKED);
}

/**
 * What the bin designer shows about the open design. A failed build shows
 * until the next one ends. The warnings come from the build of the current
 * settings only, so an edit that has not built yet reads as building.
 */
export function designScreenOf(state: ScreenState, nozzleSizeMm: number): DesignScreen {
  const { generation, wasmStatus } = state;
  const locked = lockedFeatures(state);
  if (generation.status === 'error') {
    return {
      build: 'failed',
      failure: {
        message: clip(generation.mesh?.error ?? '', DESIGN_SCREEN_LIMITS.MESSAGE),
        engine: wasmStatus === 'loading' || wasmStatus === 'unsupported' || wasmStatus === 'error',
      },
      warnings: [],
      moreWarnings: 0,
      locked,
    };
  }
  const current = generation.status === 'complete' && generation.builtEpoch === generation.epoch;
  if (!current) return { build: 'building', failure: null, warnings: [], moreWarnings: 0, locked };
  const warnings = buildWarnings(state, nozzleSizeMm);
  return {
    build: 'built',
    failure: null,
    warnings: warnings.slice(0, DESIGN_SCREEN_LIMITS.WARNINGS),
    moreWarnings: Math.max(0, warnings.length - DESIGN_SCREEN_LIMITS.WARNINGS),
    locked,
  };
}
