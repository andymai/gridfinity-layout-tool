import type { CutoutRules } from '@/agent/reader/cutoutChanges';
import { err, isErr, ok } from '@/core/result';
import type { DesignRules } from '@/agent/changes/designChanges';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { dissolveSingletonGroups } from './cutoutHierarchy';
import {
  gcCutoutGroupMetadata,
  gcMeshAssets,
  mergeCutoutUpdate,
  nextTopZIndexIn,
} from '../store/slices/cutoutSliceHelpers';
import type { Draft } from 'immer';
import type { DesignerState } from '../types/designerState';
import type { Cutout } from '../types';
import { MAX_CUTOUT_CLEARANCE } from '../types';
import { withScanFit } from '../components/panel/CutoutsSection/scanImport/scanLanding';
import { withTextFootprint } from '@/shared/utils/cutoutLabel';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import type { BinParams, ToolSetSpec } from '../types';
import type { ToolSetNames } from '@/shared/toolSets/generateToolSet';
import { fingerAccessCutouts } from './fingerAccessRule';
import { pathPocketCutout } from './pathPocket';
import { pocketOptionPatch } from './pocketOption';
import { afterCutoutWrite, toolSetStep } from './toolSetStep';
import { arrangeRules } from './cutoutArrangeRules';
import { smoothRule } from './cutoutSmoothRule';
import { checkPockets } from '../components/panel/CutoutsSection/pocketChecks';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import { knifeSlotCutout } from './knifeSlotCutout';
import { raisedRules } from './raisedRules';

type Settings = Record<string, unknown>;

const CLEARANCE_STEP_MM = 0.05;

/** The fit of a scanned outline, with more clearance by what the trace can lie outside the points. */
function withTraceFit(cutout: Cutout, slackMm: number): Cutout {
  const scanned = withScanFit(cutout, cutout.cutDepth);
  // The small part keeps a sum that lies on a step at that step, against the rounding of the sum.
  const steps = Math.ceil(((scanned.clearance ?? 0) + slackMm) / CLEARANCE_STEP_MM - 1e-9);
  const clearance = Math.round(steps * CLEARANCE_STEP_MM * 100) / 100;
  return { ...scanned, clearance: Math.min(MAX_CUTOUT_CLEARANCE, clearance) };
}

const listOf = (params: Settings): Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

const withList = (params: Settings, cutouts: Cutout[]): Settings => ({ ...params, cutouts });

const settled = (before: Settings, after: Settings): Settings =>
  afterCutoutWrite(
    before as unknown as BinParams,
    after as unknown as BinParams
  ) as unknown as Settings;

/** The update that the inspector writes, with the slice's clean-up after it. */
const update = (params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings =>
  settled(
    params,
    withList(
      params,
      listOf(params).map((c) => (c.id === id ? withTextFootprint(mergeCutoutUpdate(c, patch)) : c))
    )
  );

/** What the steps take from where they run: the app's stores, or the fixed values of a server. */
export interface CutoutEnv {
  readonly newId: () => string;
  readonly newSetId: () => string;
  /** The names that the editor's Add a tool set gives the parts. */
  readonly toolSetNames: (spec: ToolSetSpec) => ToolSetNames;
  /** The widest set that the print bed takes, in mm. */
  readonly maxSetWidthMm: () => number;
  readonly halfGridMode: () => boolean;
  /** The nozzle in the reader's print settings, or null where no card shows the reader thin plastic. */
  readonly nozzleMm: () => number | null;
  /** Why the bin stands no raised shapes, in the words of the panel's lock, or null when it does. */
  readonly raisedLock: (params: BinParams) => string | null;
}

/**
 * The cutout editor's own steps on the floor, for the pocket preparer: the
 * shape a click places, the update the inspector writes, and the removal that
 * dissolves a group of one and drops the names and models nothing uses.
 */
export function cutoutRules(design: DesignRules, env: CutoutEnv): CutoutRules {
  return {
    design,
    newId: env.newId,
    newSetId: env.newSetId,
    option: (params, id, field, value) => {
      const pocket = listOf(params).find((c) => c.id === id);
      if (pocket === undefined) return err('The floor has no such pocket.');
      const patch = pocketOptionPatch(pocket, field, value, params as unknown as BinParams);
      if (isErr(patch)) return patch;
      // A depth held from the floor follows the floor only once the designer writes the design.
      return ok(design.write(update(params, id, patch.value), {}));
    },
    addPath: (params, pocket, id, traced) => {
      const list = listOf(params);
      const made = pathPocketCutout(pocket, id);
      if (isErr(made)) return made;
      const drawn = traced ? withTraceFit(made.value, traced.slackMm) : made.value;
      const extra: Partial<Cutout> = {
        ...(pocket.rotation === undefined ? {} : { rotation: pocket.rotation }),
        ...(pocket.label === undefined ? {} : { label: pocket.label }),
      };
      const cutout = { ...mergeCutoutUpdate(drawn, extra), zIndex: nextTopZIndexIn(list) };
      return ok(settled(params, withList(params, [...list, cutout])));
    },
    add: (params, pocket, id) => {
      const list = listOf(params);
      if (pocket.shape === 'knifeSlot') {
        const slot = knifeSlotCutout({
          id,
          presetId: pocket.preset,
          handleSide: pocket.handleSide,
          x: pocket.x,
          y: pocket.y,
          quarterTurns: (pocket.rotation ?? 0) / 90,
        });
        if (slot === undefined) throw new Error(`No knife preset ${pocket.preset}.`);
        const labeled =
          pocket.label === undefined ? slot : mergeCutoutUpdate(slot, { label: pocket.label });
        return settled(
          params,
          withList(params, [...list, { ...labeled, zIndex: nextTopZIndexIn(list) }])
        );
      }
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
        ...(pocket.taper === undefined || pocket.shape !== 'trapezoid'
          ? {}
          : { taper: pocket.taper }),
      };
      const cutout = { ...mergeCutoutUpdate(placed, extra), zIndex: nextTopZIndexIn(list) };
      return settled(params, withList(params, [...list, cutout]));
    },
    update,
    raised: raisedRules(env.raisedLock),
    ...arrangeRules(update, env.halfGridMode),
    nozzleMm: env.nozzleMm,
    smooth: smoothRule(update),
    fingerAccess: (params, id, ids) => {
      const list = fingerAccessCutouts(params as unknown as BinParams, id, ids);
      return isErr(list) ? list : ok(settled(params, withList(params, list.value)));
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
    toolSet: (params, spec, ids) => {
      const step = toolSetStep(params as unknown as BinParams, spec, {
        ...ids,
        names: env.toolSetNames(spec),
        maxWidthMm: env.maxSetWidthMm(),
        halfGridMode: env.halfGridMode(),
      });
      return step.kind === 'placed'
        ? { kind: 'placed', params: step.params as unknown as Settings }
        : step;
    },
    floor: (params) => {
      const design = params as unknown as BinParams;
      const { innerW, innerD } = cutoutInterior(design);
      return { width: innerW, depth: innerD, fillMm: cutoutDepthFrame(design).fillDepthMm };
    },
    heightFor: (params, cutMm) => {
      const bin = params as unknown as BinParams;
      const { cutoutConfig } = bin;
      const grow = {
        kind: 'grow' as const,
        size: null,
        fillHeld: cutoutConfig.fillReference === 'floor',
        topOffset: cutoutConfig.topOffset,
      };
      for (let h = Math.floor(bin.height) + 1; h <= DESIGNER_CONSTRAINTS.MAX_HEIGHT; h += 1) {
        const taller = design.write(params, { height: h, cutoutConfig: { ...cutoutConfig } }, [
          'cutoutConfig.topOffset',
        ]) as unknown as BinParams;
        if (cutoutDepthFrame(taller).fillDepthMm >= cutMm) return { ...grow, height: h };
      }
      return { ...grow, height: null };
    },
  };
}
