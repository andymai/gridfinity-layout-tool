import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { ChangeChecks, ProposeBaseplateChangesData } from '@/agent/contract';
import { prepareBaseplateChanges } from '@/agent/changes/baseplateChanges';
import { plateOfItsOwn } from '@/agent/changes/plateCentering';
import type { DrawerResize } from '@/agent/changes/plateCentering';
import type {
  DrawerShiftContext,
  LowProfileContext,
  PreparedBaseplate,
  SettingDiff,
} from '@/agent/changes/baseplateChanges';
import { fitBinsToPlate } from '@/shared/utils/overhangTrim';
import { sameJson } from '@/shared/utils/stableJson';
import { stashedBinNames, stashedByWholeCells } from '@/shared/utils/stashedBins';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID, isRealLayoutId } from '@/core/constants';
import { batch } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { computeDisplacedBins, hasSupportOutside } from '@/core/cqrs/v2/domain/drawer/displacement';
import { useLayoutStore } from '@/core/store';
import { effectiveGridUnitMmY, mm } from '@/core/types';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import type { Mutations } from '@/shared/contexts';
import type { AskAiAdapter, BaseplatePlate } from '../adapter';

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
  } catch {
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

/** The names of the bins that a centered grid puts in the stash, on the open layout as it is now. */
export function stashedByChange(call: PreparedCall, prepared: PreparedBaseplate): string[] {
  const data = call.data as BaseplateCallData | null;
  if (prepared.kind !== 'preview' || !centersGrid(data?.input)) return [];
  const { params, drawer = null, lowProfileBase } = prepared;
  return stashedBinNames(useLayoutStore.getState().layout, { params, drawer, lowProfileBase });
}

type DrawerUpdate = Parameters<Mutations['updateDrawer']>[0];
type GridShift = { readonly x: number; readonly y: number };

// drawer.update clamps to a limit that prepare checked with a 1e-9 slack.
const SHIFT_SLACK_MM = 1e-6;

function shiftUpdate(layout: Layout, shift: GridShift | undefined): DrawerUpdate | null {
  if (shift === undefined) return null;
  const { gridShiftX = 0, gridShiftY = 0 } = layout.drawer;
  const update: DrawerUpdate = {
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

/**
 * The params write stashes bins by the new padding on the old shift, which
 * can drop a bin that the new shift keeps. Puts such bins back where they were.
 */
function restoreKeptBins(before: Layout, mutations: Mutations): boolean {
  const after = useLayoutStore.getState().layout;
  const displaced = new Set(
    computeDisplacedBins(
      before.bins,
      after.drawer,
      after.baseplateParams,
      after.gridUnitMm,
      effectiveGridUnitMmY(after)
    )
  );
  const placed = new Map(
    before.bins.filter((bin) => bin.layerId !== STAGING_ID).map((bin) => [bin.id, bin])
  );
  return after.bins.every((bin) => {
    const was = placed.get(bin.id);
    if (bin.layerId !== STAGING_ID || was === undefined) return true;
    if (displaced.has(bin.id) || hasSupportOutside(was, after)) return true;
    return mutations.moveBinFromStaging(bin.id, was.layerId, was.x, was.y).ok;
  });
}

/**
 * Applies baseplate changes that the reader approved, as one Undo step. The
 * changes run again on the settings as they are now, so an edit since the
 * card showed cannot slip past the checks. The params go first, so the shift
 * clamp of drawer.update sees the new padding.
 */
export function applyBaseplateCall(
  call: PreparedCall,
  mutations: Mutations,
  check?: BaseplateCheck
): Promise<ProposeBaseplateChangesData> {
  const data = call.data as BaseplateCallData;
  const open = ownLayout();
  if (open === null) return Promise.reject(new Error('No layout of the reader is open.'));
  if (open.id !== data.layoutId) return Promise.resolve(refusal(OTHER_LAYOUT));
  const prepared = prepareOn(open.layout, data.input);
  if (prepared.kind === 'refused') return Promise.resolve(prepared.data);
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
    return Promise.resolve(refusal('The settings already have these values. Nothing changed.'));
  }
  const topStep = useHistoryStore.getState().past.at(-1);
  const landed = batch(() => {
    if (writeParams) mutations.setBaseplateParams(prepared.params);
    // Before the bins are fitted: the base sets how far a wall leans and a support reaches.
    if (lowProfile !== null) mutations.setLowProfileBase(lowProfile);
    let kept = true;
    if (shift !== null) {
      mutations.updateDrawer(shift);
      kept = restoreKeptBins(before, mutations);
    }
    if (resize !== undefined) mutations.updateDrawer(resize);
    if (centersGrid(data.input)) {
      fitBinsToPlate(before, () => useLayoutStore.getState().layout, mutations);
    }
    return kept;
  });
  const after = useLayoutStore.getState().layout;
  if (after === before) {
    return Promise.resolve(refusal('The app did not take the changes. Nothing changed.'));
  }
  const shifted = landed && (prepared.shift === undefined || shiftStored(after, prepared.shift));
  if (!shifted || (resize !== undefined && !resizeStored(after, resize))) {
    const history = useHistoryStore.getState();
    if (history.past.at(-1) !== topStep) history.undo();
    const what = shifted ? 'new size of the drawer' : 'grid shift';
    return Promise.resolve(
      refusal(`The app did not take the ${what} as given, so it undid the change. Nothing changed.`)
    );
  }
  const was = plateOf(before);
  return Promise.resolve({
    outcome: 'applied',
    ...(prepared.wholeCells === undefined ? {} : { wholeCells: prepared.wholeCells }),
    ...checksOf(
      check,
      plateOf(after),
      resize === undefined ? was : { ...was, params: plateOfItsOwn(was.params, before.drawer) }
    ),
  });
}
