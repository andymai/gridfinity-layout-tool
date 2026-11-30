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
  type OutlinePatch,
} from '@/features/bin-designer/components/OutlineCleanup/cleanupFrame';
import type { Region } from '@/shared/outlineCleanup';
import type { SmoothOp } from '@/agent/contract';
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
import { hasCutSize, planCutoutCuts, subtractFront } from '@/shared/utils/cutoutCutPlan';

type Settings = Record<string, unknown>;

const listOf = (params: Settings): Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

const withList = (params: Settings, cutouts: Cutout[]): Settings => ({ ...params, cutouts });

// The card, the preview and Apply each prepare the same call: each cleanup runs once.
const cleaned = new Map<string, OutlinePatch | null>();
const CLEANED_KEPT = 16;

/** The editor's Outline cleanup of a pocket, held so that it never moves inside the original. */
function cleanedPatch(cutout: Cutout, region: Region, op: SmoothOp): OutlinePatch | null {
  const settings = {
    ...NO_CLEANUP,
    simplify: op.simplify,
    curves: op.curves ?? false,
    straighten: op.straighten ?? false,
    roundInside: op.roundInside ?? 0,
    neverInward: true,
  };
  const key = JSON.stringify([cutout.path, cutout.holes ?? null, cutout.rotation, settings]);
  const known = cleaned.get(key);
  if (known !== undefined) return known;
  const outline = cleanOutline(region, settings);
  const patch =
    outline && !isSelfIntersecting(outline.path) ? storedPatch(outline, cutout.rotation) : null;
  if (cleaned.size >= CLEANED_KEPT) cleaned.delete(cleaned.keys().next().value ?? '');
  cleaned.set(key, patch);
  return patch;
}

/**
 * The group op under which a looser outline of the pocket makes the group's
 * pocket tighter: the front shape of a subtract, or any shape of an exclude.
 */
function cutsAway(params: Settings, id: string): 'subtract' | 'exclude' | null {
  const bin = params as unknown as BinParams;
  for (const unit of planCutoutCuts(listOf(params), bin, { through: true })) {
    if (unit.kind !== 'group' || !unit.members.some((member) => member.id === id)) continue;
    if (subtractFront(unit)?.id === id) return 'subtract';
    if (unit.op === 'exclude' && unit.members.filter(hasCutSize).length > 1) return 'exclude';
  }
  return null;
}

/**
 * A pocket check inside the pocket that its new outline adds or makes worse:
 * thinner islands, or a cut further under the stacking lip. The place checks
 * after the changes cover the walls and the other pockets.
 */
function worseInside(
  before: Settings,
  after: Settings,
  id: string
): { readonly kind: 'island' | 'lip'; readonly mm: number } | null {
  const inside = (design: Settings) => {
    const bin = design as unknown as BinParams;
    return checkPockets(bin.cutouts, bin, binBoard(bin)).filter(
      (issue): issue is typeof issue & { kind: 'island' | 'lip' } =>
        issue.ids.includes(id) && (issue.kind === 'island' || issue.kind === 'lip')
    );
  };
  const had = new Map(inside(before).map((issue) => [issue.kind, issue.mm]));
  const found = inside(after).find((issue) => {
    const was = had.get(issue.kind);
    // Under the lip, more mm is worse; in an island, less is.
    return (
      was === undefined || (issue.kind === 'lip' ? issue.mm > was + 1e-6 : issue.mm < was - 1e-6)
    );
  });
  return found ? { kind: found.kind, mm: found.mm } : null;
}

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
      if (cutout.toolSetPart !== undefined) return { outcome: 'toolSetPart' };
      const away = cutsAway(params, op.id);
      if (away !== null) return { outcome: 'cutsAway', op: away };
      const patch = cleanedPatch(cutout, region, op);
      if (patch === null) return { outcome: 'none' };
      const next = update(params, op.id, patch);
      const worse = worseInside(params, next, op.id);
      return worse ? { outcome: 'worse', ...worse } : { outcome: 'smoothed', params: next };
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
