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
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { releaseMovedParts, setsWithParts } from '@/features/bin-designer/utils/toolSetMembership';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { cleanOutline, NO_CLEANUP } from '@/shared/outlineCleanup';
import {
  drawnRegion,
  storedPatch,
} from '@/features/bin-designer/components/OutlineCleanup/cleanupFrame';
import { isSelfIntersecting } from '@/features/bin-designer/components/panel/CutoutsSection/pathGeometrySegments';
import type { BinParams, ToolSetSpec } from '@/features/bin-designer/types';
import { setLimitOnBed, TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateToolSet, shiftCutout, type ToolSetNames } from '@/shared/toolSets/generateToolSet';
import { generateLayoutId, generateUUID } from '@/shared/utils/uuid';
import { planToolSetPlacement } from '@/features/bin-designer/components/panel/CutoutsSection/toolSets/planToolSetPlacement';
import { useDesignerStore } from '@/features/bin-designer';
import { useLayoutStore } from '@/core/store/layout';
import { getStaticTranslation } from '@/i18n';
import { arrangeRules } from './arrangeRules';
import { checkPockets } from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
import { binBoard } from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';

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

/** The names that the editor's Add a tool set gives the parts, in the reader's language. */
const namesFor = (spec: ToolSetSpec): ToolSetNames => ({
  pocket: (size) =>
    getStaticTranslation(
      spec.units === 'metric'
        ? 'binDesigner.toolSets.pocketNameMetric'
        : 'binDesigner.toolSets.pocketNameSae',
      { size }
    ),
  channel: getStaticTranslation('binDesigner.toolSets.fingerChannel'),
});

/** The update that the inspector writes, with the slice's clean-up after it. */
const update = (params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings =>
  settled(
    params,
    withList(
      params,
      listOf(params).map((c) => (c.id === id ? withTextFootprint(mergeCutoutUpdate(c, patch)) : c))
    )
  );

/**
 * The cutout editor's own steps on the floor, for the pocket preparer: the
 * shape a click places, the update the inspector writes, and the removal that
 * dissolves a group of one and drops the names and models nothing uses.
 */
export function cutoutRules(design: DesignRules): CutoutRules {
  return {
    design,
    newId: generateUUID,
    newSetId: generateLayoutId,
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
    update,
    ...arrangeRules(update),
    // As the Outline section's cleanup, with the pocket never tighter than it was.
    smooth: (params, op) => {
      const cutout = listOf(params).find((c) => c.id === op.id);
      const region = cutout?.shape === 'path' ? drawnRegion(cutout) : null;
      if (!cutout || !region) return { outcome: 'notPath' };
      const cleaned = cleanOutline(region, {
        ...NO_CLEANUP,
        simplify: op.simplify,
        curves: op.curves ?? false,
        straighten: op.straighten ?? false,
        roundInside: op.roundInside ?? 0,
        neverInward: true,
      });
      if (!cleaned || isSelfIntersecting(cleaned.path)) return { outcome: 'none' };
      return {
        outcome: 'smoothed',
        params: update(params, op.id, storedPatch(cleaned, cutout.rotation)),
      };
    },
    // As the check list's Fix button on the issue of that kind.
    fix: (params, id, kind) => {
      const issuesOf = (design: Settings) => {
        const bin = design as unknown as BinParams;
        return checkPockets(bin.cutouts, bin, binBoard(bin)).filter(
          (issue) =>
            issue.fix !== undefined &&
            issue.ids[0] === id &&
            (issue.kind === 'floor' || issue.kind === 'island')
        );
      };
      const offered = issuesOf(params);
      const kinds = [...new Set(offered.map((issue) => issue.kind as 'floor' | 'island'))].sort();
      if (kind === undefined && kinds.length > 1) return { outcome: 'choose', kinds };
      const issue = offered.find((found) => kind === undefined || found.kind === kind);
      if (issue?.fix === undefined) return { outcome: 'none' };
      const fixedKind = issue.kind as 'floor' | 'island';
      // A depth held from the floor follows the floor only once the designer writes the
      // design, so the next change, and the re-check, see the fix as it is stored.
      const fixed = design.write(update(params, id, issue.fix), {});
      // The fix clamps its depth, so on a thin fill it can leave the finding that it is for.
      if (issuesOf(fixed).some((left) => left.kind === fixedKind)) {
        return { outcome: 'stuck', kind: fixedKind };
      }
      return { outcome: 'fixed', params: fixed, kind: fixedKind };
    },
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
    // As useToolSets' insertSet, which grows and raises the bin in the same step; here a set
    // that needs that is handed back, since a resize goes through the design tool.
    toolSet: (params, spec, ids) => {
      const design = params as unknown as BinParams;
      const set = generateToolSet(spec, TOOL_FAMILIES[spec.family], {
        setId: ids.setId,
        idFor: () => ids.partId(),
        names: namesFor(spec),
        maxWidthMm: setLimitOnBed(useLayoutStore.getState().layout.printBedSize),
      });
      if (!set) return { kind: 'empty' };
      const plan = planToolSetPlacement(design, set, useDesignerStore.getState().ui.halfGridMode);
      if (!plan) return { kind: 'noRoom' };
      if (plan.size !== null || plan.height !== null) {
        const fillHeld = design.cutoutConfig.fillReference === 'floor';
        const { topOffset } = design.cutoutConfig;
        return { kind: 'grow', size: plan.size, height: plan.height, fillHeld, topOffset };
      }
      let list = listOf(params);
      for (const part of set.cutouts) {
        const placed = shiftCutout(part, plan.dx, plan.dy);
        list = [
          ...list,
          placed.zIndex === undefined ? { ...placed, zIndex: nextTopZIndexIn(list) } : placed,
        ];
      }
      const recipes = { ...(design.cutoutToolSets ?? {}), [ids.setId]: spec };
      return {
        kind: 'placed',
        params: settled(params, { ...withList(params, list), cutoutToolSets: recipes }),
      };
    },
    floor: (params) => {
      const design = params as unknown as BinParams;
      const { innerW, innerD } = cutoutInterior(design);
      return { width: innerW, depth: innerD, fillMm: cutoutDepthFrame(design).fillDepthMm };
    },
  };
}
