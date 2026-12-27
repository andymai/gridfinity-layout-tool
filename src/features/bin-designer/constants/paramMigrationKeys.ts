/**
 * How `migrateParams` reads each field of a stored design.
 *
 * A new field of `BinParams` fails the type check here until one of the two
 * lists names it. Without that, `...rest` in `migrateParams` loads it raw and
 * nobody decides what an old or damaged value becomes. An optional field that a
 * design never used must stay an absent key: the community fingerprint hashes
 * the params, so a new key makes every published design look like another one.
 */

import type { Assert, KeysMatch } from '@/shared/schema/assert';
import type { BinParams } from '../types';

/**
 * `migrateParams` has a line of its own for each of these. That line does not
 * always check the value: `style` and `inserts` get a default only when nothing
 * or `null` is stored, and any other damaged value loads raw.
 */
export const HANDLED_KEYS = [
  'base',
  'style',
  'compartments',
  'scoop',
  'interiorFilletMm',
  'label',
  'walls',
  'slide',
  'handles',
  'pullTab',
  'slotConfig',
  'dividerPieces',
  'inserts',
  'cutouts',
  'cutoutConfig',
  'raisedShapes',
  'meshAssets',
  'cutoutGroupNames',
  'cutoutToolSets',
  'labelList',
  'wallPattern',
  'floorPattern',
  'splitConnectors',
  'splitToFitBed',
  'splitMode',
  'featureColors',
  'textDefaults',
  'surfaceText',
  'lid',
  'knifeRest',
  'wallLabelSlots',
  'extraWallHeightMm',
  'slant',
] as const;

/**
 * `...rest` loads these with the value that is stored, on purpose. `overhang` is
 * one of them, but a wall that leans gets its angles and flare corrected afterwards.
 */
export const STORED_AS_IS = [
  'width',
  'depth',
  'height',
  'fractionalEdgeX',
  'fractionalEdgeY',
  'fractionalEdgeManualX',
  'fractionalEdgeManualY',
  'gridUnitMm',
  'gridUnitMmY',
  'magnetAnchor',
  'nozzleSizeMm',
  'heightUnitMm',
  'wallThickness',
  'cellMask',
  'overhang',
] as const;

type HandledKey = (typeof HANDLED_KEYS)[number];
type StoredAsIsKey = (typeof STORED_AS_IS)[number];

export type _EveryFieldIsListed = Assert<KeysMatch<keyof BinParams, HandledKey | StoredAsIsKey>>;
export type _NoFieldIsInBothLists = Assert<
  KeysMatch<Exclude<StoredAsIsKey, HandledKey>, StoredAsIsKey>
>;
