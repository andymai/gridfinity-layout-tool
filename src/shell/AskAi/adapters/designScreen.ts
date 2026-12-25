import { DESIGN_SCREEN_LIMITS } from '@/agent/contract/designScreenLimits';
import { useLabsStore } from '@/core/store';
import type {
  DesignScreen,
  DesignWarning,
  LockedControlData,
  SelectedPart,
} from '@/agent/contract/designScreen';
import type { OnScreen } from '@/agent/contract/onScreen';
import { isEffectiveTile } from '@/features/bin-designer/types/base';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import { controlLocks, missingSlideTray } from '@/features/bin-designer/utils/controlLocks';
import { partName } from '@/features/bin-designer/utils/partName';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { getEnglishText } from '@/i18n';
import { getCompartmentBounds } from '@/shared/utils/compartmentGrid';
import { minPrintableStemMm } from '@/shared/utils/typePlan';

type ScreenState = Pick<DesignerState, 'params' | 'generation' | 'wasmStatus' | 'ui'>;
type BuildScreen = Omit<DesignScreen, 'locked' | 'selected'>;

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

function buildWarnings(state: Omit<ScreenState, 'ui'>, nozzleSizeMm: number): DesignWarning[] {
  const mesh = state.generation.mesh;
  if (mesh === null) return [];
  // One warning of each other kind at most, so they come before the caption list that the cap cuts.
  const warnings: DesignWarning[] = [];
  // The worker cuts STL imprints only into a solid body (`dimensions.solid`), so elsewhere no file brings them.
  const imprints = state.params.base.solid || isEffectiveTile(state.params.base);
  const pending = imprints ? (mesh.pendingCutouts ?? []) : [];
  if (pending.length > 0) {
    // Cut as read_my_cutouts cuts them, so the two reads name a pocket alike.
    const ids = pending.slice(0, DESIGN_SCREEN_LIMITS.POCKET_IDS).map((id) => id.slice(0, 64));
    warnings.push({ code: 'meshFilesPending', ids, total: pending.length });
  }
  const noTray = missingSlideTray(state.params, getEnglishText);
  if (noTray !== undefined) {
    warnings.push({ code: 'slideTrayMissing', reason: clip(noTray, DESIGN_SCREEN_LIMITS.REASON) });
  }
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
  const host = (state.params.label.mode ?? 'text') === 'socket' ? 'plate' : 'tab';
  for (const o of mesh.labelTextOverflow ?? []) {
    warnings.push({
      code: 'captionDropped',
      scope: o.scope,
      index: o.index,
      host,
      tooShort: o.tooShort === true,
      fitsAtDepthMm: o.fitsAtDepthMm ?? null,
    });
  }
  return warnings;
}

// The preview puts these ahead of the build, and a build never starts after them.
const ENGINE_FAILURES: Partial<Record<DesignerState['wasmStatus'], string>> = {
  unsupported: 'This browser cannot run the 3D engine.',
  error: 'The 3D engine failed to load.',
};

const noWarnings = (): Pick<DesignScreen, 'warnings' | 'moreWarnings'> => ({
  warnings: [],
  moreWarnings: 0,
});

/**
 * The preview's state, in its order: an engine that did not load, then a
 * failed build. A failure and the warnings come from the build of the current
 * settings only: an edit raises the epoch at once and keeps the last result
 * until the next build lands, so it reads as building.
 */
export function buildScreenOf(state: Omit<ScreenState, 'ui'>, nozzleSizeMm: number): BuildScreen {
  const { generation, wasmStatus } = state;
  const engineFailure = ENGINE_FAILURES[wasmStatus];
  if (engineFailure !== undefined) {
    return { build: 'failed', failure: { message: engineFailure, engine: true }, ...noWarnings() };
  }
  const settled = generation.builtEpoch === generation.epoch;
  if (settled && generation.status === 'error') {
    const message = clip(generation.mesh?.error ?? '', DESIGN_SCREEN_LIMITS.MESSAGE);
    return { build: 'failed', failure: { message, engine: false }, ...noWarnings() };
  }
  if (!settled || generation.status !== 'complete') {
    return { build: 'building', failure: null, ...noWarnings() };
  }
  const warnings = buildWarnings(state, nozzleSizeMm);
  return {
    build: 'built',
    failure: null,
    warnings: warnings.slice(0, DESIGN_SCREEN_LIMITS.WARNINGS),
    moreWarnings: Math.max(0, warnings.length - DESIGN_SCREEN_LIMITS.WARNINGS),
  };
}

/** The panel's locks, in English for the model. A labs feature that is off has no section to lock. */
function lockedControls(state: ScreenState, nozzleSizeMm: number): LockedControlData[] {
  const facts = { nozzleSizeMm, shapeEditorOpen: state.ui.shapeEditorOpen };
  const slideTray = useLabsStore.getState().isFeatureEnabled('sliding_tray');
  return controlLocks(state.params, getEnglishText, facts)
    .filter((lock) => slideTray || lock.control !== 'slide.enabled')
    .map(({ control, reason }) => ({ control, reason: clip(reason, DESIGN_SCREEN_LIMITS.REASON) }));
}

function compartmentIds(part: BinPart): readonly number[] {
  if (part.kind === 'compartment') return [part.id];
  return part.kind === 'divider' ? part.between : [];
}

type Selection = Pick<ScreenState, 'params' | 'ui'>;

const partOf = ({ params, ui }: Selection): BinPart | undefined =>
  ui.selectedPartKey === null
    ? undefined
    : binParts(params).find(({ key }) => key === ui.selectedPartKey);

/** The ids of all pockets that are selected, for read_my_cutouts. */
export function selectedPocketsOf(state: Selection): readonly string[] {
  const part = partOf(state);
  return part?.kind === 'cutout' ? part.ids : [];
}

function selectedPart(state: Selection): SelectedPart | null {
  const part = partOf(state);
  if (!part) return null;
  const { params } = state;
  const pockets = selectedPocketsOf(state);
  const morePockets = pockets.length - DESIGN_SCREEN_LIMITS.POCKET_IDS;
  return {
    name: clip(partName(part, params, getEnglishText), DESIGN_SCREEN_LIMITS.PART_NAME),
    compartments: compartmentIds(part).flatMap((id) => {
      const bounds = getCompartmentBounds(params.compartments, id);
      if (!bounds) return [];
      const { minCol, maxCol, minRow, maxRow } = bounds;
      return [{ id, columns: [minCol + 1, maxCol + 1], rows: [minRow + 1, maxRow + 1] }];
    }),
    pockets: pockets.slice(0, DESIGN_SCREEN_LIMITS.POCKET_IDS).map((id) => id.slice(0, 64)),
    ...(morePockets > 0 && { morePockets }),
  };
}

/** What the bin designer shows about the open design: the preview's state, the panel's locks and the selected part. */
export function designScreenOf(state: ScreenState, nozzleSizeMm: number): DesignScreen {
  const selected = selectedPart(state);
  return {
    ...buildScreenOf(state, nozzleSizeMm),
    locked: lockedControls(state, nozzleSizeMm),
    ...(selected && { selected }),
  };
}

// Gaps of the preview alone: the plate cap, and a file that the export waits for.
const PREVIEW_ONLY: ReadonlySet<DesignWarning['code']> = new Set([
  'platesNotPreviewed',
  'meshFilesPending',
]);

/**
 * The hint that goes with each question, from the same read: a failed build, or
 * a warning that the print differs from the settings.
 */
export function designOnScreen(state: ScreenState, nozzleSizeMm: number): OnScreen | undefined {
  const { build, warnings } = buildScreenOf(state, nozzleSizeMm);
  if (build === 'failed') return 'failedBuild';
  if (build === 'building') return undefined;
  return warnings.some((w) => !PREVIEW_ONLY.has(w.code)) ? 'warnings' : undefined;
}
