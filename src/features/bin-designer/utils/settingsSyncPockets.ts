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

/** The pockets, raised shapes and lid holes that reach past the face they are drawn on. */
export function countStrayPockets(params: BinParams): number {
  const outside = (list: readonly Cutout[], width: number, depth: number): number =>
    copiesOf(list, true).filter(({ cutout }) => {
      const { minX, minY, maxX, maxY } = getRotatedBounds(cutout);
      return Math.min(minX, minY, width - maxX, depth - maxY) < -EDGE_MM;
    }).length;
  const { innerW, innerD } = cutoutInterior(params);
  const window = cutsLid(params) ? lidCutoutWindow(params) : null;
  return (
    (cutsBody(params) ? outside(params.cutouts, innerW, innerD) : 0) +
    (standsShapes(params) ? outside(params.raisedShapes ?? [], innerW, innerD) : 0) +
    (window ? outside(params.lid.cutouts ?? [], window.spanW, window.spanD) : 0)
  );
}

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
