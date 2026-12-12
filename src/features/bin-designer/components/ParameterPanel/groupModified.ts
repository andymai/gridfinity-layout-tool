/**
 * Which panel groups hold something changed from the defaults.
 *
 * Drives the dot on a scroll view's group header and on a rail item, so a
 * collapsed group or a closed page still says where the edits are.
 */

import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, DesignerCategory } from '@/features/bin-designer/types';

import { fieldModified, paramFieldModified } from './paramFieldModified';

export type PanelGroup = Exclude<DesignerCategory, 'selection'>;

/**
 * Where a param is edited. Anything unlisted belongs to Shape, which is what
 * makes this safe to leave alone: a field added later lands on a real group
 * rather than being silently dropped from the comparison, and a dot in the
 * wrong place is visible where a missing one is not. Shape owns the size, walls,
 * custom footprint, drawer fit, and split fields by that fallback.
 */
const GROUP_OF: Partial<Record<keyof BinParams, PanelGroup>> = {
  lid: 'top',
  handles: 'shape',
  pullTab: 'shape',
  base: 'base',
  style: 'interior',
  compartments: 'interior',
  scoop: 'interior',
  interiorFilletMm: 'interior',
  label: 'interior',
  slotConfig: 'interior',
  dividerPieces: 'interior',
  inserts: 'interior',
  cutouts: 'interior',
  cutoutConfig: 'interior',
  cutoutGroupNames: 'interior',
  cutoutToolSets: 'interior',
  meshAssets: 'interior',
  knifeRest: 'interior',
  slide: 'interior',
  wallLabelSlots: 'interior',
  floorPattern: 'base',
  wallPattern: 'finishing',
  featureColors: 'finishing',
  gridUnitMm: 'finishing',
  gridUnitMmY: 'finishing',
  heightUnitMm: 'finishing',
  nozzleSizeMm: 'finishing',
};

/**
 * Params edited from more than one group, deliberately left out.
 *
 * `surfaceText` holds wall text (Finishing) and lid text (Top) in one map, and
 * `textDefaults` styles text on both label tabs (Interior) and the lid.
 * Attributing either to a single group would light the wrong dot, a worse
 * failure than not lighting one, because a dot that is sometimes wrong cannot be
 * trusted anywhere.
 */
const SPANS_GROUPS: ReadonlySet<string> = new Set(['surfaceText', 'textDefaults']);

/** The Top rim fields live in `base` but are edited in Top. */
const TOP_RIM_FIELDS: ReadonlySet<string> = new Set([
  'stackingLip',
  'lipTip',
  'lipNotches',
  'rimFillet',
  'rimFilletRadius',
]);

function bothKeys(a: object, b: object): Set<string> {
  return new Set([...Object.keys(a), ...Object.keys(b)]);
}

export function modifiedGroups(params: BinParams): Record<PanelGroup, boolean> {
  const modified: Record<PanelGroup, boolean> = {
    shape: false,
    top: false,
    interior: false,
    base: false,
    finishing: false,
  };

  // Both sides, so an optional field the defaults omit (`cellMask`) still
  // counts once a design carries it.
  for (const key of bothKeys(DEFAULT_BIN_PARAMS, params)) {
    if (SPANS_GROUPS.has(key)) continue;
    if (key === 'base') {
      if (!paramFieldModified(params, key)) continue;
      const current = params.base as unknown as Record<string, unknown>;
      const defaults = DEFAULT_BIN_PARAMS.base as unknown as Record<string, unknown>;
      for (const field of bothKeys(defaults, current)) {
        if (fieldModified(current, defaults, field)) {
          modified[TOP_RIM_FIELDS.has(field) ? 'top' : 'base'] = true;
        }
      }
      continue;
    }
    if (paramFieldModified(params, key)) {
      modified[GROUP_OF[key as keyof BinParams] ?? 'shape'] = true;
    }
  }

  return modified;
}
