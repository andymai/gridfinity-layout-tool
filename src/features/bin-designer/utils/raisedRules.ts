import type { RaisedRules } from '@/agent/reader/raisedChanges';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import { trapezoidEnds } from '@/shared/utils/cutoutTrapezoid';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import type { Draft } from 'immer';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { isCutoutOffBoard } from '../components/panel/CutoutsSection/offBoardCutouts';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';
import {
  gcCutoutGroupMetadata,
  mergeCutoutUpdate,
  nextTopZIndexIn,
} from '../store/slices/cutoutSliceHelpers';
import { CHAMFER_SHAPES, maxEntryChamfer } from '../types';
import type { BinParams, Cutout } from '../types';
import type { DesignerState } from '../types/designerState';
import { MAX_RAISED_SHAPES, asRaisedShape } from '../types/raisedShape';
import { dissolveSingletonGroups } from './cutoutHierarchy';
import { pocketOptionPatch } from './pocketOption';
import { repeatPatch } from './pocketRepeat';

type Settings = Record<string, unknown>;

const listOf = (params: Settings): Cutout[] =>
  Array.isArray(params.raisedShapes) ? (params.raisedShapes as Cutout[]) : [];

// An empty list is stored as an absent key, as the loader writes it.
const withList = (params: Settings, list: readonly Cutout[]): Settings => ({
  ...params,
  raisedShapes: list.length > 0 ? list.map(asRaisedShape) : undefined,
});

const round = (value: number): number => Math.round(value * 100) / 100;

const isLength = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The limit of the top round control: the height, or half of the short side. */
function topRoundMax(shape: Cutout): number {
  const ends = shape.shape === 'trapezoid' ? trapezoidEnds(shape) : null;
  const across = ends ? Math.min(ends.top, ends.bottom) : shape.width;
  return Math.max(0, Math.min(shape.cutDepth, Math.min(across, shape.depth) / 2));
}

function optionPatch(
  shape: Cutout,
  option: Parameters<RaisedRules['option']>[2],
  value: unknown,
  params: Settings
): Result<Partial<Cutout>, string> {
  const design = params as unknown as BinParams;
  const flares = CHAMFER_SHAPES.includes(shape.shape);
  switch (option) {
    case 'topRound': {
      const max = topRoundMax(shape);
      return isLength(value) && value <= max
        ? ok({ scoopRadiusW: value, scoopRadiusD: value })
        : err(`topRound is in mm, from 0 to ${round(max)}: the height, or half of the short side.`);
    }
    case 'flare': {
      const max = flares ? maxEntryChamfer(shape.cutDepth) : 0;
      if (max <= 0) return err(`A ${shape.shape} raised shape of this height takes no flare.`);
      return isLength(value) && value <= max
        ? ok({ chamferWidth: value })
        : err(`flare is in mm, from 0 to ${round(max)} at this height.`);
    }
    case 'flareProfile':
      if (!flares) return err(`A ${shape.shape} raised shape takes no flare.`);
      if (value !== 'chamfer' && value !== 'round') return err('flareProfile is chamfer or round.');
      return ok({ entryProfile: value === 'chamfer' ? undefined : value });
    case 'cornerRadius':
      return pocketOptionPatch(shape, 'cornerRadius', value, design);
    case 'repeat':
      return repeatPatch(
        shape,
        value,
        binBoard(design),
        listOf(params).reduce((sum, c) => {
          if (c.id === shape.id || c.hidden === true) return sum;
          return sum + (c.array ? arrayInstanceCount(c.array) : 1);
        }, 0)
      );
  }
}

/**
 * The cutout editor's own steps on its raised board, for the raised shape
 * preparer. `lock` words why a bin stands none, as the panel does.
 */
export function raisedRules(lock: (params: BinParams) => string | null): RaisedRules {
  const update = (params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings =>
    withList(
      params,
      listOf(params).map((c) => (c.id === id ? mergeCutoutUpdate(c, patch) : c))
    );
  return {
    lock: (params) => lock(params as unknown as BinParams),
    maxHeightMm: (params) => raisedShapeMaxHeightMm(params as unknown as BinParams),
    maxShapes: MAX_RAISED_SHAPES,
    floor: (params) => {
      const { innerW, innerD } = cutoutInterior(params as unknown as BinParams);
      return { width: innerW, depth: innerD };
    },
    offFloor: (params, shape) => {
      const board = binBoard(params as unknown as BinParams);
      try {
        return isCutoutOffBoard(shape, board);
      } catch {
        // A damaged repeat stands as its one stored shape.
        return isCutoutOffBoard({ ...shape, array: undefined }, board);
      }
    },
    add: (params, shape, id) => {
      const list = listOf(params);
      const placed = createDefaultCutout(
        id,
        shape.shape,
        shape.x,
        shape.y,
        shape.width,
        shape.depth
      );
      const extra: Partial<Cutout> = {
        cutDepth: shape.height,
        ...(shape.rotation === undefined ? {} : { rotation: shape.rotation }),
        ...(shape.sides === undefined || shape.shape !== 'polygon' ? {} : { sides: shape.sides }),
        ...(shape.taper === undefined || shape.shape !== 'trapezoid' ? {} : { taper: shape.taper }),
      };
      const made = { ...mergeCutoutUpdate(placed, extra), zIndex: nextTopZIndexIn(list) };
      return withList(params, [...list, made]);
    },
    update,
    option: (params, id, option, value) => {
      const shape = listOf(params).find((c) => c.id === id);
      if (shape === undefined) return err('The floor has no such raised shape.');
      const patch = optionPatch(shape, option, value, params);
      return isErr(patch) ? patch : ok(update(params, id, patch.value));
    },
    remove: (params, id) => {
      // The store's own clean-up runs on its draft; a copy of the params stands in for it.
      const kept = dissolveSingletonGroups(listOf(params).filter((c) => c.id !== id));
      const next = withList(params, kept);
      gcCutoutGroupMetadata({ params: next } as unknown as Draft<DesignerState>);
      return next;
    },
  };
}
