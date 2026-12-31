import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { ChangeChecks, PlateChange, ProposeBaseplateChangesData } from '@/agent/contract';
import { prepareBaseplateChanges } from '@/agent/changes/baseplateChanges';
import { summarizeBaseplate } from '@/agent/changes/baseplateSummary';
import { plateOfItsOwn } from '@/agent/changes/plateCentering';
import type { DrawerResize } from '@/agent/changes/plateCentering';
import type {
  DrawerShiftContext,
  LowProfileContext,
  PreparedBaseplate,
  SettingDiff,
} from '@/agent/changes/baseplateChanges';
import { magnetPositionsForCell } from '@/shared/generation/magnetPositions';
import { roundMm } from '@/shared/utils/computeAnchoredPaddings';
import { fitBinsToPlate, stashBinsWithoutRoom } from '@/shared/utils/overhangTrim';
import { sameJson } from '@/shared/utils/stableJson';
import { stashedBinNames, stashedByPlate, stashedByWholeCells } from '@/shared/utils/stashedBins';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { isRealLayoutId } from '@/core/constants';
import { batch } from '@/core/cqrs';
import type { GridShiftChange } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { effectiveGridUnitMmY, mm } from '@/core/types';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import { reportChangeError } from '@/features/ask-ai/utils/changeErrors';
import { loadPlateSplit } from '@/features/ask-ai/adapter';
import type { AskAiAdapter, BaseplatePlate, PlateSplitOf } from '@/features/ask-ai/adapter';

export type BaseplateCheck = NonNullable<AskAiAdapter['checkChange']>;

/** What a baseplate change carries to the card and to Apply. */
export interface BaseplateCallData extends ChangeChecks {
  readonly tool: 'baseplate';
  /** The model's own input, which Apply runs again on the settings as they are then. */
  readonly input: unknown;
  readonly layoutId: string | null;
  readonly changes: readonly SettingDiff[];
  /** The settings after the changes, which the baseplate page previews. */
  readonly params: StoredBaseplateParams | null;
}

export const isBaseplateCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'baseplate';

function ownLayout(): { id: string; layout: Layout } | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return isRealLayoutId(activeLayoutId) ? { id: activeLayoutId, layout } : null;
}

const settingsOf = (layout: Layout): StoredBaseplateParams =>
  layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;

const plateOf = (layout: Layout): BaseplatePlate => ({
  params: settingsOf(layout),
  gridShift: { x: layout.drawer.gridShiftX ?? 0, y: layout.drawer.gridShiftY ?? 0 },
  lowProfileBase: layout.lowProfileBase === true,
});

const shiftContextOf = (layout: Layout): DrawerShiftContext => ({
  drawer: layout.drawer,
  gridUnitMm: layout.gridUnitMm,
  gridUnitMmY: effectiveGridUnitMmY(layout),
  stashedBy: (whole, even) => stashedByWholeCells(layout, whole, even),
});

export type LowProfileRule = (layout: Layout, params: StoredBaseplateParams) => boolean;

const noSnapClip: LowProfileRule = (_layout, params) =>
  params.connectorNubs !== true || params.connectorStyle !== 'snapClip';

let lowProfileRule: LowProfileRule = noSnapClip;

export function registerLowProfileRule(rule: LowProfileRule | null): void {
  lowProfileRule = rule ?? noSnapClip;
}

const lowProfileContextOf = (layout: Layout): LowProfileContext => ({
  lowProfileBase: layout.lowProfileBase,
  snapClipFits: (params) => lowProfileRule(layout, params),
});

const prepareOn = (layout: Layout, input: unknown) =>
  prepareBaseplateChanges(
    settingsOf(layout),
    input,
    layout.drawer,
    shiftContextOf(layout),
    lowProfileContextOf(layout)
  );

// An Apply that has written must still answer, so a throw reads as checks that did not run.
function checksOf(
  check: BaseplateCheck | undefined,
  after: BaseplatePlate,
  before: BaseplatePlate
): ReturnType<BaseplateCheck> | Record<string, never> {
  if (check === undefined) return {};
  try {
    return check(after, before);
  } catch (error) {
    reportChangeError('ask_ai_apply_change', 'baseplate', error);
    return { checksFailed: true };
  }
}

const summaryOf = (input: unknown): string => {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : '';
};

const centersGrid = (input: unknown): boolean =>
  (input as { center?: unknown } | null)?.center !== undefined;

const refusal = (reason: string): ProposeBaseplateChangesData => ({
  outcome: 'refused',
  path: null,
  reason,
});

export const SEVERAL_BASEPLATE_SETS = refusal(
  'The app takes one set of baseplate changes at a time. Put every change in one call.'
);

/** Runs proposed baseplate changes on the open layout's settings, for the card. */
export function prepareBaseplateCall(call: BrowserCall, check?: BaseplateCheck): PreparedCall {
  const open = ownLayout();
  const empty: BaseplateCallData = {
    tool: 'baseplate',
    input: call.input,
    layoutId: open?.id ?? null,
    changes: [],
    params: null,
  };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: summaryOf(call.input),
    preview: null,
    data: empty,
  };
  if (open === null) return { ...base, unavailable: true };
  const prepared = prepareOn(open.layout, call.input);
  // The app refused the changes, so the reader has nothing to decide: they go back at once.
  if (prepared.kind === 'refused') return { ...base, unavailable: false, settled: prepared.data };
  const live = plateOf(open.layout);
  const proposed: BaseplatePlate = {
    params: prepared.shown ?? prepared.params,
    gridShift: prepared.shift ?? live.gridShift,
    lowProfileBase: prepared.lowProfileBase ?? live.lowProfileBase,
  };
  const data: BaseplateCallData = {
    ...empty,
    changes: prepared.changes,
    params: prepared.params,
    ...checksOf(check, proposed, live),
  };
  return { ...base, data, unavailable: false };
}

const OTHER_LAYOUT = 'Nothing changed: the reader opened another layout before applying.';

/**
 * The changes run again on the open layout's settings as they are now, for a
 * preview or for the card, so an edit since the card first showed is in them.
 * Null when another layout is open or the changes no longer prepare.
 */
export function currentBaseplateChange(call: PreparedCall) {
  const data = call.data as BaseplateCallData | null;
  const open = ownLayout();
  if (data === null || open === null || open.id !== data.layoutId) return null;
  return prepareOn(open.layout, data.input);
}

/** The names of the bins that the change puts in the stash, on the open layout as it is now. */
export function stashedByChange(call: PreparedCall, prepared: PreparedBaseplate): string[] {
  const data = call.data as BaseplateCallData | null;
  if (prepared.kind !== 'preview') return [];
  const { layout } = useLayoutStore.getState();
  const { params, drawer = null, lowProfileBase, shift } = prepared;
  const writes = { params, drawer, lowProfileBase };
  return centersGrid(data?.input)
    ? stashedBinNames(layout, writes)
    : stashedByPlate(layout, { ...writes, gridShift: shiftUpdate(layout, shift) ?? undefined });
}

type GridShift = { readonly x: number; readonly y: number };

// drawer.update clamps to a limit that prepare checked with a 1e-9 slack.
const SHIFT_SLACK_MM = 1e-6;

function shiftUpdate(layout: Layout, shift: GridShift | undefined): GridShiftChange | null {
  if (shift === undefined) return null;
  const { gridShiftX = 0, gridShiftY = 0 } = layout.drawer;
  const update: GridShiftChange = {
    ...(shift.x === gridShiftX ? {} : { gridShiftX: mm(shift.x) }),
    ...(shift.y === gridShiftY ? {} : { gridShiftY: mm(shift.y) }),
  };
  return Object.keys(update).length === 0 ? null : update;
}

const shiftStored = (layout: Layout, shift: GridShift): boolean =>
  Math.abs((layout.drawer.gridShiftX ?? 0) - shift.x) <= SHIFT_SLACK_MM &&
  Math.abs((layout.drawer.gridShiftY ?? 0) - shift.y) <= SHIFT_SLACK_MM;

const resizeStored = ({ drawer }: Layout, resize: DrawerResize): boolean =>
  drawer.width === resize.width && drawer.depth === resize.depth;

interface ApplyBaseplateOptions {
  readonly plateShaped?: AskAiAdapter['plateShaped'];
  readonly onApplied?: () => void;
}

const WHOLE_CELL = { centerX: 0, centerY: 0, widthUnits: 1, depthUnits: 1 };

function hasCornerMagnets(layout: Layout): boolean {
  const { magnetHoles, magnetDiameter, stackPrint } = settingsOf(layout);
  if (!magnetHoles || stackPrint?.enabled === true) return false;
  const pitchY = effectiveGridUnitMmY(layout);
  const { gridUnitMm, magnetAnchor } = layout;
  return (
    magnetPositionsForCell(WHOLE_CELL, magnetDiameter / 2, gridUnitMm, pitchY, magnetAnchor)
      .length === 4
  );
}

function plateFactsOf(layout: Layout, splitOf: PlateSplitOf): PlateChange['after'] {
  const { plateMm } = summarizeBaseplate(layout);
  const { pieces, marginRails, stack } = splitOf(layout);
  return {
    widthMm: roundMm(plateMm.width),
    depthMm: roundMm(plateMm.depth),
    pieces: stack?.plates ?? pieces,
    rails: marginRails * (stack?.sets ?? 1),
  };
}

async function plateChangeOf(
  before: Layout,
  after: Layout,
  plateShaped: AskAiAdapter['plateShaped']
): Promise<{ plate?: PlateChange }> {
  try {
    const splitOf = await loadPlateSplit();
    if (splitOf === null) return {};
    const was = settingsOf(before);
    const now = settingsOf(after);
    const magnetsOn = !was.magnetHoles && hasCornerMagnets(after);
    const wholeCellsOn = was.wholeCellsOnly !== true && now.wholeCellsOnly === true;
    return {
      plate: {
        before: plateFactsOf(before, splitOf),
        after: plateFactsOf(after, splitOf),
        ...(magnetsOn ? { cornerMagnets: true } : {}),
        ...(wholeCellsOn && plateShaped?.(after) === false ? { wholeCellsIdle: true } : {}),
      },
    };
  } catch (error) {
    reportChangeError('ask_ai_apply_change', 'baseplate', error);
    return {};
  }
}

/**
 * Applies baseplate changes that the reader approved, as one Undo step. The
 * changes run again on the settings as they are now, so an edit since the
 * card showed cannot slip past the checks.
 */
export async function applyBaseplateCall(
  call: PreparedCall,
  mutations: Mutations,
  check?: BaseplateCheck,
  { plateShaped, onApplied }: ApplyBaseplateOptions = {}
): Promise<ProposeBaseplateChangesData> {
  const data = call.data as BaseplateCallData;
  const open = ownLayout();
  if (open === null) throw new Error('No layout of the reader is open.');
  if (open.id !== data.layoutId) return refusal(OTHER_LAYOUT);
  const prepared = prepareOn(open.layout, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const before = open.layout;
  const writeParams = !sameJson(before.baseplateParams, prepared.params);
  const shift = shiftUpdate(before, prepared.shift);
  const lowProfile =
    prepared.lowProfileBase === undefined ||
    prepared.lowProfileBase === (before.lowProfileBase === true)
      ? null
      : prepared.lowProfileBase;
  const resize = prepared.drawer;
  if (!writeParams && shift === null && lowProfile === null && resize === undefined) {
    return refusal('The settings already have these values. Nothing changed.');
  }
  const history = useHistoryStore.getState();
  batch(() => {
    // First: the base sets how far a wall leans and a support reaches, which decides the bins that stay.
    if (lowProfile !== null) mutations.setLowProfileBase(lowProfile);
    if (writeParams) mutations.setBaseplateParams(prepared.params, shift ?? undefined);
    else if (shift !== null) mutations.updateDrawer(shift);
    if (resize !== undefined) mutations.updateDrawer(resize);
    const settle = centersGrid(data.input) ? fitBinsToPlate : stashBinsWithoutRoom;
    settle(before, () => useLayoutStore.getState().layout, mutations);
  });
  const after = useLayoutStore.getState().layout;
  if (after === before) {
    return refusal('The app did not take the changes. Nothing changed.');
  }
  const shifted = prepared.shift === undefined || shiftStored(after, prepared.shift);
  if (!shifted || (resize !== undefined && !resizeStored(after, resize))) {
    history.rollBack(history);
    const what = shifted ? 'new size of the drawer' : 'grid shift';
    return refusal(
      `The app did not take the ${what} as given, so it undid the change. Nothing changed.`
    );
  }
  const was = plateOf(before);
  const checks = checksOf(
    check,
    plateOf(after),
    resize === undefined ? was : { ...was, params: plateOfItsOwn(was.params, before.drawer) }
  );
  onApplied?.();
  return {
    outcome: 'applied',
    ...(prepared.wholeCells === undefined ? {} : { wholeCells: prepared.wholeCells }),
    ...(await plateChangeOf(before, after, plateShaped)),
    ...checks,
  };
}
