import type { NewPocket } from '@/agent/contract';
import type { CutoutRules } from '@/agent/reader/cutoutChanges';
import type { DesignRules } from '@/agent/reader/designChanges';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { dissolveSingletonGroups } from '@/features/bin-designer/store/helpers';
import {
  gcCutoutGroupMetadata,
  gcMeshAssets,
  mergeCutoutUpdate,
  nextTopZIndexIn,
} from '@/features/bin-designer/store/slices/cutoutSliceHelpers';
import type { Draft } from 'immer';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { Cutout } from '@/features/bin-designer/types';
import { withTextFootprint } from '@/shared/utils/cutoutLabel';
import { generateUUID } from '@/shared/utils/uuid';
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { releaseMovedParts, setsWithParts } from '@/features/bin-designer/utils/toolSetMembership';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import type { BinParams } from '@/features/bin-designer/types';

type Settings = Record<string, unknown>;

const listOf = (params: Settings): Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

const withList = (params: Settings, cutouts: Cutout[]): Settings => ({ ...params, cutouts });

/**
 * What the cutout slice does after each of its writes: a tool set part that
 * changed loses its part, and a set with no part left loses its recipe.
 */
function settled(before: Settings, after: Settings): Settings {
  const base = before as unknown as BinParams;
  let next = after as unknown as BinParams;
  const released = releaseMovedParts(base, next);
  if (released) next = { ...next, cutouts: released };
  const sets = setsWithParts(next.cutouts, next.cutoutToolSets);
  if (sets !== null) next = { ...next, cutoutToolSets: sets };
  return next as unknown as Settings;
}

/**
 * The cutout editor's own steps on the floor, for the pocket preparer: the
 * shape a click places, the update the inspector writes, and the removal that
 * dissolves a group of one and drops the names and models nothing uses.
 */
export function cutoutRules(design: DesignRules): CutoutRules {
  return {
    design,
    newId: generateUUID,
    add: (params, pocket: NewPocket, id) => {
      const list = listOf(params);
      const placed = createDefaultCutout(
        id,
        pocket.shape,
        pocket.x,
        pocket.y,
        pocket.width,
        pocket.depth
      );
      const extra: Partial<Cutout> = {
        ...(pocket.rotation === undefined ? {} : { rotation: pocket.rotation }),
        ...(pocket.cutDepth === undefined ? {} : { cutDepth: pocket.cutDepth }),
        ...(pocket.label === undefined ? {} : { label: pocket.label }),
        ...(pocket.sides === undefined || pocket.shape !== 'polygon'
          ? {}
          : { sides: pocket.sides }),
      };
      const cutout = { ...mergeCutoutUpdate(placed, extra), zIndex: nextTopZIndexIn(list) };
      return settled(params, withList(params, [...list, cutout]));
    },
    update: (params, id, patch) =>
      settled(
        params,
        withList(
          params,
          listOf(params).map((c) =>
            c.id === id ? withTextFootprint(mergeCutoutUpdate(c, patch)) : c
          )
        )
      ),
    remove: (params, id) => {
      // The store's own clean-up runs on its draft; a copy of the params stands in for it.
      const state = {
        params: {
          ...params,
          cutouts: dissolveSingletonGroups(listOf(params).filter((c) => c.id !== id)),
        },
      } as unknown as Draft<DesignerState>;
      gcMeshAssets(state);
      gcCutoutGroupMetadata(state);
      return settled(params, state.params);
    },
    floor: (params) => {
      const design = params as unknown as BinParams;
      const { innerW, innerD } = cutoutInterior(design);
      return { width: innerW, depth: innerD, fillMm: cutoutDepthFrame(design).fillDepthMm };
    },
  };
}
