import { getRotatedBounds } from '@/features/bin-designer/components/panel/CutoutsSection/geometryCore';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { isRaisedShapeKind } from '@/shared/types/bin';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { cutoutDepthMode } from '@/shared/utils/cutoutDepth';
import {
  cutoutWallHeightMm,
  heldCutoutFillMm,
  topOffsetForFillHeight,
} from '@/shared/utils/cutoutFill';
import { lidCutoutWindow } from '@/shared/utils/lidCutoutPlan';
import { cutoutsLock, lidCutoutsLock, raisedShapesLock } from './controlLocks';
import { copiesOf } from './cutoutArrangeRules';
import { engine, withoutUndefined } from './settingsSyncParts';
import type { Reason, SyncContext, SyncKey } from './settingsSyncParts';

const cutsBody = ({ style, cutouts }: BinParams): boolean =>
  style === 'solid' && cutouts.length > 0;

/** Shapes that show, also where the floor under them is gone. */
const standsShapes = ({ style, raisedShapes }: BinParams): boolean =>
  style === 'standard' &&
  (raisedShapes ?? []).some(({ hidden, shape }) => hidden !== true && isRaisedShapeKind(shape));

const cutsLid = ({ lid }: BinParams): boolean => lid.enabled && (lid.cutouts?.length ?? 0) > 0;

export const buildsPockets = (params: BinParams): boolean =>
  cutsBody(params) || standsShapes(params) || params.inserts.length > 0 || cutsLid(params);

export const pocketsLostWith = (from: BinParams, to: BinParams): string | undefined => {
  const lost = (builds: (params: BinParams) => boolean): boolean => builds(from) && !builds(to);
  if (lost(cutsBody) || lost(standsShapes)) return 'interiorStyle';
  return lost(cutsLid) ? 'lid' : undefined;
};

const EDGE_MM = 0.05;

/** How far each copy of a pocket reaches past each side of its face, by family and place in the list. */
export type PocketReach = ReadonlyMap<string, readonly number[]>;

export function pocketReach(params: BinParams): PocketReach {
  const reach = new Map<string, readonly number[]>();
  const measure = (family: string, list: readonly Cutout[], width: number, depth: number): void =>
    copiesOf(list, true).forEach(({ cutout }, i) => {
      const { minX, minY, maxX, maxY } = getRotatedBounds(cutout);
      reach.set(`${family}${i}`, [-minX, -minY, maxX - width, maxY - depth]);
    });
  const { innerW, innerD } = cutoutInterior(params);
  if (cutsBody(params)) measure('body', params.cutouts, innerW, innerD);
  // The worker places an insert by its center, from the center of the interior; a quarter turn swaps its sides.
  params.inserts.forEach(({ x, y, width, depth, shape, rotation }, i) => {
    const deep = shape === 'circle' || shape === 'hexagon' ? width : depth;
    const [halfW, halfD] = rotation % 180 === 0 ? [width / 2, deep / 2] : [deep / 2, width / 2];
    const [sideW, sideD] = [innerW / 2, innerD / 2];
    reach.set(`insert${i}`, [
      halfW - x - sideW,
      halfD - y - sideD,
      x + halfW - sideW,
      y + halfD - sideD,
    ]);
  });
  if (standsShapes(params)) measure('raised', params.raisedShapes ?? [], innerW, innerD);
  const window = cutsLid(params) ? lidCutoutWindow(params) : null;
  if (window) measure('lid', params.lid.cutouts ?? [], window.spanW, window.spanD);
  return reach;
}

/** A pocket can run out through a wall on purpose, so it only has to reach no further than it was drawn. */
export const reachesFurther = (pockets: PocketReach, drawn: PocketReach): boolean =>
  [...pockets].some(([key, sides]) =>
    sides.some((side, i) => side > Math.max(0, drawn.get(key)?.[i] ?? 0) + EDGE_MM)
  );

export const pocketsLock = (params: BinParams, { t }: SyncContext): Reason =>
  (cutsBody(params) ? cutoutsLock(params, t) : undefined) ??
  (standsShapes(params) ? raisedShapesLock(params, t) : undefined) ??
  (params.inserts.length > 0 ? engine('inserts', params, t) : undefined) ??
  (cutsLid(params) ? lidCutoutsLock(params, t) : undefined);

/** A pocket held to the floor or through the bin has a depth that the designer works out for each bin. */
const authoredPockets = (list: BinParams['cutouts'] | undefined): unknown =>
  list?.map((cutout) =>
    cutoutDepthMode(cutout) === 'fixed' ? cutout : { ...cutout, cutDepth: null }
  );

export const cutoutKeys = [
  'cutouts',
  'cutoutConfig',
  'cutoutGroupNames',
  'cutoutToolSets',
  'meshAssets',
  'raisedShapes',
  'inserts',
  'knifeRest',
] as const satisfies readonly SyncKey[];

const roundedMm = (mm: number | null): number | null =>
  mm === null ? null : Math.round(mm * 100) / 100;

/** The pockets of `source`, with a fill that is measured from the floor put at the same height. */
export function writePockets(target: BinParams, source: BinParams): BinParams {
  const fill = heldCutoutFillMm(source);
  const pockets = Object.fromEntries(cutoutKeys.map((key) => [key, source[key]]));
  return withoutUndefined({
    ...target,
    ...pockets,
    cutoutConfig:
      fill === null
        ? source.cutoutConfig
        : {
            ...source.cutoutConfig,
            topOffset: topOffsetForFillHeight(cutoutWallHeightMm(target), fill),
          },
    lid: withoutUndefined({ ...target.lid, cutouts: source.lid.cutouts }),
  });
}

export function readPockets(params: BinParams): unknown {
  const { topOffset, ...config } = params.cutoutConfig;
  return {
    cutouts: authoredPockets(params.cutouts),
    config: { ...config, fill: roundedMm(heldCutoutFillMm(params)) ?? topOffset },
    names: params.cutoutGroupNames,
    toolSets: params.cutoutToolSets,
    meshes: params.meshAssets && Object.keys(params.meshAssets).sort(),
    raised: authoredPockets(params.raisedShapes),
    inserts: params.inserts,
    knifeRest: params.knifeRest,
    lid: params.lid.cutouts,
  };
}
