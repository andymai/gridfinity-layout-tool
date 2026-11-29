import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { getCommandSchema } from '@/core/cqrs/validation/schemas';
import type { StoredBaseplateParams } from '@/core/types';
import { proposeBaseplateChangesInput } from '@/agent/contract';
import type { ProposeBaseplateChangesData } from '@/agent/contract';
import { valueAt, withValueAt } from './settingsPatch';

/** Every setting a baseplate change may set. The drawer size is the layout's, not the plate's. */
export const BASEPLATE_KEYS: readonly (keyof StoredBaseplateParams)[] = [
  'magnetHoles',
  'magnetDiameter',
  'magnetDepth',
  'magnetCrushRibs',
  'magnetChamfer',
  'magnetPopOutHoles',
  'paddingLeft',
  'paddingRight',
  'paddingFront',
  'paddingBack',
  'paddingAnchor',
  'overTile',
  'overTileHalfGrid',
  'overTileHalfGridSolidLeftover',
  'wholeCellsOnly',
  'connectorNubs',
  'lightweight',
  'ecoPlate',
  'solidFloor',
  'solidFloorThickness',
  'syncWithLayout',
  'baseplateWidth',
  'baseplateDepth',
  'invertDovetails',
  'preferIdenticalPieces',
  'connectorStyle',
  'connectorSlotsAllEdges',
  'connectorFitOffset',
  'cornerRadius',
  'cornerRadii',
  'fractionalEdgeX',
  'fractionalEdgeY',
  'detachMargins',
  'detachMarginConnector',
  'stackPrint',
  'splitOverride',
  'screwHoles',
  'mountMagnets',
];

const KEYS: ReadonlySet<string> = new Set(BASEPLATE_KEYS);

/** One setting that a change set moves, as the card lists it. */
export interface SettingDiff {
  readonly path: string;
  readonly from: unknown;
  readonly to: unknown;
}

export type PreparedBaseplate =
  | {
      readonly kind: 'preview';
      readonly params: StoredBaseplateParams;
      readonly changes: readonly SettingDiff[];
    }
  | { readonly kind: 'refused'; readonly data: ProposeBaseplateChangesData }
  | { readonly kind: 'invalid' };

const refused = (path: string | null, reason: string): PreparedBaseplate => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, 400) },
});

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Runs proposed baseplate changes on the settings as they are now: each path
 * must name a baseplate setting, the result must pass the checks that the
 * layout command runs, and the app's own clean-up must keep every value as
 * given, so a value out of range is refused instead of quietly changed.
 */
export function prepareBaseplateChanges(
  stored: StoredBaseplateParams,
  input: unknown
): PreparedBaseplate {
  const parsed = proposeBaseplateChangesInput.safeParse(input);
  if (!parsed.success) return { kind: 'invalid' };
  let params = stored;
  for (const change of parsed.data.set) {
    const key = change.path.split('.')[0];
    if (!KEYS.has(key)) {
      return refused(change.path, `${key} is not a baseplate setting.`);
    }
    params = withValueAt(params, change.path, change.value);
  }
  const checked = getCommandSchema('layout.setBaseplateParams')?.safeParse({ params });
  if (checked && !checked.success) {
    const issue = checked.error.issues[0];
    const path = issue.path.slice(1).join('.') || null;
    return refused(path, issue.message);
  }
  const cleaned = migrateBaseplateParams(params);
  const paths = [...new Set(parsed.data.set.map((change) => change.path))];
  for (const path of paths) {
    // Compared with the settings after every change, since a later change can refine an earlier one.
    const intended = valueAt(params, path);
    const kept = valueAt(cleaned, path);
    if (intended !== undefined && !same(kept, intended)) {
      return refused(
        path,
        `The app would store ${JSON.stringify(kept ?? null)} instead, so the value is out of range or does not fit the other settings.`
      );
    }
  }
  const changes = paths
    .map((path) => ({ path, from: valueAt(stored, path), to: valueAt(cleaned, path) }))
    .filter((diff) => !same(diff.from, diff.to));
  return { kind: 'preview', params: cleaned, changes };
}
