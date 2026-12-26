import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { getCommandSchema } from '@/core/cqrs/validation/schemas';
import type { Drawer, StoredBaseplateParams } from '@/core/types';
import { BASEPLATE_PARAMS_KEYS } from '@/shared/schema/layoutKeys';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { sameJson } from '@/shared/utils/stableJson';
import { proposeBaseplateChangesInput } from '@/agent/contract';
import type { ProposeBaseplateChangesData, WholeCellGrid } from '@/agent/contract';
import { issueRefusal, pathFits, valueAt, withValueAt } from '@/agent/changes/settingsPatch';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import { loneClearance } from '@/agent/changes/magnetClearance';
import { centerPlate, plateOfItsOwn } from '@/agent/changes/plateCentering';
import type { CenteringContext, DrawerResize } from '@/agent/changes/plateCentering';
import { splitFits } from '@/agent/changes/splitFits';
import type { PlateDrawer } from '@/agent/changes/splitFits';

// The most items a list in the baseplate settings may hold, such as split columns.
const MAX_LIST_ITEMS = 100;

/** Every setting a baseplate change may set. The drawer size is the layout's, not the plate's. */
export const BASEPLATE_KEYS: readonly (keyof StoredBaseplateParams)[] = BASEPLATE_PARAMS_KEYS;

const KEYS: ReadonlySet<string> = new Set(BASEPLATE_KEYS);

export type { PlateDrawer, SettingDiff };

export type PreparedBaseplate =
  | {
      readonly kind: 'preview';
      readonly params: StoredBaseplateParams;
      readonly changes: readonly SettingDiff[];
      /** The drawer's grid shift after the change, in mm; set only when the change moves it. */
      readonly shift?: { readonly x: number; readonly y: number };
      readonly lowProfileBase?: boolean;
      /** The size that the drawer takes, when a synced plate drops its half cells. */
      readonly drawer?: DrawerResize;
      /** The plate to show and check until Apply, while the drawer keeps its size. */
      readonly shown?: StoredBaseplateParams;
      readonly wholeCells?: WholeCellGrid;
    }
  | { readonly kind: 'refused'; readonly data: ProposeBaseplateChangesData };

const refused = (path: string | null, reason: string): PreparedBaseplate => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, 400) },
});

/**
 * The open layout's drawer, which a grid shift needs: the shift is stored on
 * the drawer, and its limit comes from the drawer's outline frame.
 */
export interface DrawerShiftContext extends CenteringContext {
  readonly drawer: CenteringContext['drawer'] & Pick<Drawer, 'gridShiftX' | 'gridShiftY'>;
}

export interface LowProfileContext {
  readonly lowProfileBase: boolean | undefined;
  readonly snapClipFits: (params: StoredBaseplateParams) => boolean;
}

const LOW_PROFILE_KEY = 'lowProfileBase';

const SNAP_CLIP_BLOCKED =
  'Snap clips need a taller plate than a low-profile base gives. In the same change, set connectorStyle to dovetail, puzzle or dovetailKey, or set magnetHoles or solidFloor to true. Nothing changed.';

const SHIFT_KEYS: ReadonlySet<string> = new Set(['gridShiftX', 'gridShiftY']);
const LAYOUT_KEYS: ReadonlySet<string> = new Set([...SHIFT_KEYS, LOW_PROFILE_KEY]);
// Keeps a shift computed at exactly the limit from failing on float noise.
const SHIFT_EPS_MM = 1e-9;

type ShiftCheck =
  | { readonly ok: true; readonly shift: { readonly x: number; readonly y: number } }
  | { readonly ok: false; readonly refusal: PreparedBaseplate };

// The drawer.update command clamps a shift past the limit in silence, so a proposal is refused instead.
function checkShift(
  params: StoredBaseplateParams,
  context: DrawerShiftContext,
  given: { readonly x?: number; readonly y?: number }
): ShiftCheck {
  const path = given.x === undefined ? 'gridShiftY' : 'gridShiftX';
  const fail = (at: string, reason: string): ShiftCheck => ({
    ok: false,
    refusal: refused(at, reason),
  });
  if (context.drawer.outline === undefined) {
    return fail(
      path,
      'The drawer has no custom shape, so the grid has no shift. In a rectangle drawer the padding sets the margins: change paddingLeft, paddingRight, paddingFront and paddingBack instead.'
    );
  }
  if (params.syncWithLayout === false) {
    return fail(
      path,
      'The plate does not sync with the layout, so the drawer shape and its grid shift do not reach it. Set syncWithLayout to true in the same change to shift the grid.'
    );
  }
  const limits = drawerFrameShiftLimits(
    context.drawer,
    params,
    context.gridUnitMm,
    context.gridUnitMmY
  );
  const axes = [
    { key: 'gridShiftX', value: given.x, limit: limits.x },
    { key: 'gridShiftY', value: given.y, limit: limits.y },
  ] as const;
  for (const axis of axes) {
    if (axis.value !== undefined && Math.abs(axis.value) > axis.limit + SHIFT_EPS_MM) {
      const limit = Math.round(axis.limit * 100) / 100;
      return fail(
        axis.key,
        `${axis.key} can go from -${limit} to ${limit} mm with these settings, so ${axis.value} mm does not fit.`
      );
    }
  }
  return {
    ok: true,
    shift: {
      x: given.x ?? context.drawer.gridShiftX ?? 0,
      y: given.y ?? context.drawer.gridShiftY ?? 0,
    },
  };
}

// What a centering can move besides the settings that the change names.
const CENTERED_PATHS = [
  'paddingLeft',
  'paddingRight',
  'paddingFront',
  'paddingBack',
  'paddingAnchor',
  'baseplateWidth',
  'baseplateDepth',
  'splitOverride',
];

const drawerDiffs = (drawer: PlateDrawer, to: DrawerResize | null): SettingDiff[] =>
  to === null
    ? []
    : [
        { path: 'drawerWidth', from: drawer.width, to: to.width },
        { path: 'drawerDepth', from: drawer.depth, to: to.depth },
      ].filter((diff) => diff.from !== diff.to);

/**
 * Runs proposed baseplate changes on the settings as they are now: each path
 * must name a baseplate setting, the result must pass the checks that the
 * layout command runs, and the app's own clean-up must keep every value as
 * given, so a value out of range is refused instead of quietly changed.
 * `gridShiftX` and `gridShiftY` are the drawer's, so they pass only with
 * `shiftContext`, and come back as `shift` apart from the plate settings.
 * `center` needs it too, and runs last, on the settings that the changes leave.
 */
export function prepareBaseplateChanges(
  stored: StoredBaseplateParams,
  input: unknown,
  drawer?: PlateDrawer,
  shiftContext?: DrawerShiftContext,
  lowProfileContext?: LowProfileContext
): PreparedBaseplate {
  const parsed = proposeBaseplateChangesInput.safeParse(input);
  if (!parsed.success) {
    const { path, reason } = issueRefusal(input, parsed.error.issues.at(0));
    return refused(path, reason);
  }
  const set = parsed.data.set ?? [];
  let params = stored;
  const shift: { x?: number; y?: number } = {};
  let lowProfileBase: boolean | undefined;
  for (const change of set) {
    const key = change.path.split('.')[0];
    if (key === LOW_PROFILE_KEY) {
      if (lowProfileContext === undefined) {
        return refused(
          change.path,
          `${key} is stored on the open layout, not on the baseplate, so it needs the open layout, and this change has none. Nothing changed.`
        );
      }
      if (change.path !== key) {
        return refused(change.path, `${key} is true or false, with no setting inside it.`);
      }
      if (typeof change.value !== 'boolean') {
        return refused(change.path, `${key} takes true or false.`);
      }
      lowProfileBase = change.value;
      continue;
    }
    if (SHIFT_KEYS.has(key)) {
      if (shiftContext === undefined) {
        return refused(
          change.path,
          `${key} is stored on the drawer of the open layout, not on the baseplate, so it needs the open layout, and this change has none. Nothing changed.`
        );
      }
      if (change.path !== key) {
        return refused(change.path, `${key} is a number, with no setting inside it.`);
      }
      if (typeof change.value !== 'number') {
        return refused(change.path, `${key} takes a number of mm.`);
      }
      if (key === 'gridShiftX') shift.x = change.value;
      else shift.y = change.value;
      continue;
    }
    if (!KEYS.has(key)) {
      return refused(change.path, `${key} is not a baseplate setting.`);
    }
    if (!pathFits(params, change.path, MAX_LIST_ITEMS)) {
      return refused(change.path, 'The index is past the end of its list.');
    }
    params = withValueAt(params, change.path, change.value);
  }
  const lone = loneClearance(set, stored);
  if (lone !== null) return refused(lone.path, lone.reason);
  const checked = getCommandSchema('layout.setBaseplateParams')?.safeParse({ params });
  if (checked && !checked.success) {
    const issue = checked.error.issues[0];
    const path = issue.path.slice(1).join('.') || null;
    return refused(path, issue.message);
  }
  const cleaned = migrateBaseplateParams(params);
  const paths = [
    ...new Set(set.map((change) => change.path).filter((path) => !LAYOUT_KEYS.has(path))),
  ];
  for (const path of paths) {
    // Compared with the settings after every change, since a later change can refine an earlier one.
    const intended = valueAt(params, path);
    const kept = valueAt(cleaned, path);
    if (intended !== undefined && !sameJson(kept, intended)) {
      return refused(
        path,
        `The app would store ${JSON.stringify(kept ?? null)} instead, so the value is out of range or does not fit the other settings.`
      );
    }
  }
  const splitTouched = paths.some((path) => path.split('.')[0] === 'splitOverride');
  if (splitTouched && drawer !== undefined && !splitFits(cleaned, drawer)) {
    return refused(
      'splitOverride',
      'The columns must add up to the plate width and the rows to its depth, in whole grid cells, with any half cell on its fractional edge.'
    );
  }
  const { center } = parsed.data;
  const centered =
    center === undefined ? null : centerPlate(cleaned, center, shiftContext, lowProfileBase);
  if (centered?.ok === false) return refused('center', centered.reason);
  const final = centered?.params ?? cleaned;
  const moved = centered === null ? paths : [...new Set([...paths, ...CENTERED_PATHS])];
  const resize = centered?.drawer ?? null;
  const changes = [
    ...moved
      .map((path) => ({ path, from: valueAt(stored, path), to: valueAt(final, path) }))
      .filter((diff) => !sameJson(diff.from, diff.to)),
    ...(shiftContext === undefined ? [] : drawerDiffs(shiftContext.drawer, resize)),
  ];
  const lowProfile = checkLowProfile(final, lowProfileContext, lowProfileBase);
  if (!lowProfile.ok) return lowProfile.refusal;
  if (shiftContext === undefined || (shift.x === undefined && shift.y === undefined)) {
    const all = [...changes, ...lowProfile.changes];
    if (centered !== null && all.length === 0) return refused('center', centered.already);
    return {
      kind: 'preview',
      params: final,
      changes: all,
      ...lowProfile.field,
      ...(shiftContext !== undefined && resize !== null
        ? {
            drawer: resize,
            shown: plateOfItsOwn(final, { ...shiftContext.drawer, ...resize }),
          }
        : {}),
      ...(centered?.wholeCells === undefined ? {} : { wholeCells: centered.wholeCells }),
    };
  }
  // Checked on the settings after the change, since padding and sync in the same change move the limit.
  const checkedShift = checkShift(cleaned, shiftContext, shift);
  if (!checkedShift.ok) return checkedShift.refusal;
  const { drawer: current } = shiftContext;
  const shiftChanges = [
    { path: 'gridShiftX', from: current.gridShiftX ?? 0, to: checkedShift.shift.x },
    { path: 'gridShiftY', from: current.gridShiftY ?? 0, to: checkedShift.shift.y },
  ].filter((diff) => diff.from !== diff.to);
  return {
    kind: 'preview',
    params: cleaned,
    changes: [...changes, ...shiftChanges, ...lowProfile.changes],
    shift: checkedShift.shift,
    ...lowProfile.field,
  };
}

type LowProfileCheck =
  | {
      readonly ok: true;
      readonly changes: readonly SettingDiff[];
      readonly field: { readonly lowProfileBase?: boolean };
    }
  | { readonly ok: false; readonly refusal: PreparedBaseplate };

function checkLowProfile(
  params: StoredBaseplateParams,
  context: LowProfileContext | undefined,
  value: boolean | undefined
): LowProfileCheck {
  if (context === undefined || value === undefined) return { ok: true, changes: [], field: {} };
  const from = context.lowProfileBase === true;
  if (value && !from) {
    let fits: boolean;
    try {
      fits = context.snapClipFits(params);
    } catch {
      fits = false;
    }
    if (!fits) return { ok: false, refusal: refused(LOW_PROFILE_KEY, SNAP_CLIP_BLOCKED) };
  }
  return {
    ok: true,
    changes: from === value ? [] : [{ path: LOW_PROFILE_KEY, from, to: value }],
    field: { lowProfileBase: value },
  };
}
