import { limitMm, withinLimit } from '@/agent/contract';
import { CHECK_LIMITS } from '@/agent/contract/checks';
import type { RaisedRules } from '@/agent/reader/raisedChanges';
import { err, isErr, mapErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { arrayInstanceCount, groupRepeatConfig } from '@/shared/utils/cutoutArray';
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
import { CHAMFER_SHAPES, DEFAULT_GROUP_OP, defaultEntryChamfer, maxEntryChamfer } from '../types';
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

const isLength = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

// The limit of CutoutScoopControls, which the raised inspector shows as its top round.
function topRoundMax(shape: Cutout): number {
  const ends = shape.shape === 'trapezoid' ? trapezoidEnds(shape) : null;
  const across = ends ? Math.min(ends.top, ends.bottom) : shape.width;
  return Math.max(0, Math.min(shape.cutDepth, Math.min(across, shape.depth) / 2));
}

const topRoundText = (max: number): string =>
  `topRound is in mm, from 0 to ${limitMm(max)}: the height, or half of the short side.`;
const flareText = (max: number): string =>
  `flare is in mm, from 0 to ${limitMm(max)} at this height.`;

// The generator rounds only a union group's top, as the inspector's squareTop rule hides it.
const squareTop = (shape: Cutout): boolean =>
  shape.groupId !== null && (shape.groupOp ?? DEFAULT_GROUP_OP) !== 'union';

// The worker repeats a whole group by the repeat its shown members agree on.
function builtArray(params: Settings, shape: Cutout): Cutout['array'] {
  if (shape.groupId === null) return shape.array;
  return groupRepeatConfig(
    listOf(params).filter((c) => c.groupId === shape.groupId && c.hidden !== true)
  );
}

function copiesOf(array: Cutout['array']): number {
  if (!array) return 1;
  try {
    return arrayInstanceCount(array);
  } catch {
    return 1;
  }
}

const NO_EDGES =
  'Each top edge of this raised rectangle is off, so a top round builds nothing. The reader turns its edges on under Top round in the bin designer.';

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
      if (squareTop(shape)) {
        return err(
          'A raised shape in a subtract, intersect or exclude group builds a square top: only a union group rounds its top.'
        );
      }
      const edges = shape.scoopEdges;
      // The inspector offers edges only on a rectangle outside a group, where they apply.
      if (
        isLength(value) &&
        value > 0 &&
        shape.shape === 'rectangle' &&
        shape.groupId === null &&
        edges !== undefined &&
        !(edges.left || edges.right || edges.front || edges.back)
      ) {
        return err(NO_EDGES);
      }
      const max = topRoundMax(shape);
      return isLength(value) && withinLimit(value, max)
        ? ok({ scoopRadiusW: value, scoopRadiusD: value })
        : err(topRoundText(max));
    }
    case 'flare': {
      const max = flares ? maxEntryChamfer(shape.cutDepth) : 0;
      if (max <= 0) return err(`A ${shape.shape} raised shape of this height takes no flare.`);
      return isLength(value) && withinLimit(value, max)
        ? ok({ chamferWidth: value })
        : err(flareText(max));
    }
    case 'flareProfile':
      if (!flares) return err(`A ${shape.shape} raised shape takes no flare.`);
      if (value !== 'chamfer' && value !== 'round') return err('flareProfile is chamfer or round.');
      return ok({ entryProfile: value === 'chamfer' ? undefined : value });
    case 'cornerRadius':
      return pocketOptionPatch(shape, 'cornerRadius', value, design);
    case 'repeat':
      // A member's own write would leave a sibling's repeat to drive the group.
      if (shape.groupId !== null) {
        return err(
          'A raised shape in a group repeats with its whole group, which the reader sets on the raised board.'
        );
      }
      if (shape.shape === 'path') {
        return err(
          'A raised path shape takes no repeat. The reader copies it in the bin designer.'
        );
      }
      return mapErr(
        repeatPatch(
          shape,
          value,
          binBoard(design),
          listOf(params).reduce((sum, c) => {
            if (c.id === shape.id || c.hidden === true) return sum;
            return sum + copiesOf(builtArray(params, c));
          }, 0)
        ),
        // repeatPatch words its refusals for pockets.
        (reason) =>
          reason.replace(/\bpockets\b/g, 'raised shapes').replace(/\bpocket\b/g, 'raised shape')
      );
  }
}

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
      const array = builtArray(params, shape);
      try {
        return isCutoutOffBoard({ ...shape, array }, board);
      } catch {
        // A damaged repeat stands as its one stored shape.
        return isCutoutOffBoard({ ...shape, array: undefined }, board);
      }
    },
    limitProblem: (shape, option) => {
      if (option === 'topRound') {
        const max = topRoundMax(shape);
        const radius = Math.max(shape.scoopRadiusW ?? 0, shape.scoopRadiusD ?? 0);
        return withinLimit(radius, max) ? null : topRoundText(max);
      }
      if (option !== 'flare' || !CHAMFER_SHAPES.includes(shape.shape)) return null;
      const max = maxEntryChamfer(shape.cutDepth);
      return withinLimit(shape.chamferWidth ?? 0, max) ? null : flareText(max);
    },
    copies: (params) =>
      listOf(params).reduce(
        (sum, c) => (c.hidden === true ? sum : sum + copiesOf(builtArray(params, c))),
        0
      ),
    maxCopies: CHECK_LIMITS.POCKET_COPIES,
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
      const height = shape.height ?? placed.cutDepth;
      const extra: Partial<Cutout> = {
        cutDepth: height,
        // The click's flare suits its own height, so a new height takes the default of its own.
        ...(placed.chamferWidth === undefined
          ? {}
          : {
              chamferWidth: defaultEntryChamfer(Math.min(shape.width, shape.depth), height),
            }),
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
