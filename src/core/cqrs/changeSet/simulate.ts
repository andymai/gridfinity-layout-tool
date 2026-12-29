import { produce } from 'immer';
import type { Draft } from 'immer';
import * as z from 'zod';
import { CATEGORY_COLOR_PALETTE, CONSTRAINTS, STAGING_ID, isFractional } from '@/core/constants';
import { err, isErr, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Layout } from '@/core/types';
import { lowestBinHeight } from '@/shared/utils/lowestBinHeight';
import type { DesignHeightOf } from '@/shared/utils/lowestBinHeight';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { getCommandSchema } from '../validation/schemas';
import type { CommandType } from '../commands';
import type { CommandDefShape, HandleCtx } from '../v2/types';
import { addBin } from '../v2/domain/bin/addBin';
import { deleteBin } from '../v2/domain/bin/deleteBin';
import { moveBinFromStaging } from '../v2/domain/bin/moveBinFromStaging';
import { moveBinToStaging } from '../v2/domain/bin/moveBinToStaging';
import { updateBin, violatesLock } from '../v2/domain/bin/updateBin';
import { addCategory } from '../v2/domain/category/addCategory';
import { addLayer } from '../v2/domain/layer/addLayer';
import { setDrawerOutline } from '../v2/domain/drawer/setDrawerOutline';
import { updateDrawer } from '../v2/domain/drawer/updateDrawer';
import { setLowProfileBase } from '@/core/cqrs/v2/domain/layout/setLowProfileBase';
import { setPrintBedSize } from '@/core/cqrs/v2/domain/layout/setPrintBedSize';
import { changeSetSchema } from './schema';
import { linkProblem } from './linkStep';
import { marginEditOf, marginShapeProblem, marginUpdates } from './marginStep';
import { planOutline, sameOutline } from './outlineStep';
import { heldUpright, slantRefusal, type SlantRun } from './slantStep';
import type { ChangeOp, ChangeSet, EntityRef } from './schema';

type EventOf<D extends { apply: (event: never, draft: never) => void }> = Parameters<D['apply']>[0];

/** The events that a change set's ops emit, in the shapes their own commands apply. */
export type ChangeSetEvent =
  | EventOf<typeof addBin>
  | EventOf<typeof updateBin>
  | EventOf<typeof deleteBin>
  | EventOf<typeof moveBinToStaging>
  | EventOf<typeof moveBinFromStaging>
  | EventOf<typeof addCategory>
  | EventOf<typeof addLayer>
  | EventOf<typeof updateDrawer>
  | EventOf<typeof setDrawerOutline>
  | EventOf<typeof setLowProfileBase>
  | EventOf<typeof setPrintBedSize>;

export interface ChangeSetFailure {
  readonly opIndex: number;
  /** Null when the set as a whole is malformed. */
  readonly op: ChangeOp['op'] | null;
  readonly reason: string;
}

/** What the bus gives a command beside the layout. */
export type ChangeSetEnv = Pick<HandleCtx<'layout'>, 'defaultLayerHeight'> & {
  /** The caller can send setDrawerOutline, which MCP edits and change links cannot. */
  readonly drawerShapes?: boolean;
  readonly designHeightOf?: DesignHeightOf;
};

const tooLow = (lowest: number): string => `height: The bin must be at least ${lowest} units tall.`;

export interface SimulatedChangeSet {
  readonly layout: Layout;
  readonly events: readonly ChangeSetEvent[];
  readonly refs: Readonly<Record<string, string>>;
}

type RefKind = 'bin' | 'layer' | 'category';

const SIZE_LOCKED =
  'The size of this bin is locked. If the reader wants it resized, give locked: false in the same set as the new size.';
const LOCK_AFTER_RESIZE =
  'A bin that locks in this op keeps its size. Resize it with locked: false, then lock it with a later updateBin.';

const round = (mm: number): number => Math.round(mm * 100) / 100;

function describeError(error: unknown): string {
  if (error !== null && typeof error === 'object') {
    const { message, reason } = error as { message?: unknown; reason?: unknown };
    if (typeof message === 'string' && typeof reason === 'string') return `${message}: ${reason}`;
    if (typeof message === 'string') return message;
  }
  return String(error);
}

/**
 * Runs one command as the bus would: the bus's schema check, then the
 * command's own `handle` on the current state, then its `apply`.
 */
function runStep<TPayload, TValue, TEventType extends string, TEventPayload>(
  def: CommandDefShape<CommandType, TPayload, TValue, TEventType, TEventPayload, unknown, 'layout'>,
  payload: TPayload,
  layout: Layout,
  env: ChangeSetEnv
): Result<
  { layout: Layout; value: TValue; event: { type: TEventType; payload: TEventPayload } },
  string
> {
  const schema = getCommandSchema(def.type);
  if (schema) {
    const parsed = z.safeParse(schema, payload);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) =>
        issue.path.length === 0 ? issue.message : `${issue.path.join('.')}: ${issue.message}`
      );
      return err(issues.join('; '));
    }
  }
  const handled = def.handle(payload, { ...env, aggregate: layout });
  if (isErr(handled)) return err(describeError(handled.error));
  const event = { type: def.emitted, payload: handled.value.event.payload };
  const next = produce(layout, (draft) => {
    def.apply(event, draft);
  });
  return ok({ layout: next, value: handled.value.value, event });
}

/** Applies a change set's events in order, as one edit. */
export function applyChangeSetEvents(
  draft: Draft<Layout>,
  events: readonly ChangeSetEvent[]
): void {
  for (const recorded of events) {
    // Simulation froze each payload, and within one draft Immer does not
    // draft an object that an earlier op inserted. A later op on that bin
    // would then write to the frozen original, so each op gets its own copy.
    const event = structuredClone(recorded);
    switch (event.type) {
      case 'bin.added':
        addBin.apply(event, draft);
        break;
      case 'bin.updated':
        updateBin.apply(event, draft);
        break;
      case 'bin.deleted':
        deleteBin.apply(event, draft);
        break;
      case 'bin.movedToStaging':
        moveBinToStaging.apply(event, draft);
        break;
      case 'bin.movedFromStaging':
        moveBinFromStaging.apply(event, draft);
        break;
      case 'category.added':
        addCategory.apply(event, draft);
        break;
      case 'layer.added':
        addLayer.apply(event, draft);
        break;
      case 'drawer.updated':
        updateDrawer.apply(event, draft);
        break;
      case 'drawer.outlineSet':
        setDrawerOutline.apply(event, draft);
        break;
      case 'layout.lowProfileBaseSet':
        setLowProfileBase.apply(event, draft);
        break;
      case 'layout.printBedSizeSet':
        setPrintBedSize.apply(event, draft);
        break;
      default: {
        const _exhaustive: never = event;
        throw new Error(`change set: unknown event ${JSON.stringify(_exhaustive)}`);
      }
    }
  }
}

// An example in the range that setGridSize takes.
function halfSizeExample(size: number): number {
  return size + 0.5 <= CONSTRAINTS.GRID_MAX ? size + 0.5 : size - 0.5;
}

/**
 * Runs every op of a change set on a copy of the layout, with the same
 * validation as a real edit. The result is all or nothing: the first op that
 * fails stops the run and names itself.
 */
export function simulateChangeSet(
  layout: Layout,
  input: ChangeSet,
  env: ChangeSetEnv = {}
): Result<SimulatedChangeSet, ChangeSetFailure> {
  // Parsing applies the schema's trims, so a ref or a label matches its use.
  const parsed = changeSetSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    const index = issue?.path[0] === 'ops' ? issue.path[1] : undefined;
    const opIndex = typeof index === 'number' ? index : 0;
    return err({
      opIndex,
      op: typeof index === 'number' ? (input.ops.at(index)?.op ?? null) : null,
      reason: issue?.message ?? 'The change set is malformed.',
    });
  }
  const changeSet = parsed.data;
  let current = layout;
  const events: ChangeSetEvent[] = [];
  const refs = new Map<string, { kind: RefKind; id: string }>();
  // The design that this set linked each bin to, which a later update of the bin must still fit.
  const linked = new Map<string, string>();
  // The bins that this set put on a layer or sized, which a later grid resize must not push off.
  const placed = new Set<string>();

  for (const [opIndex, op] of changeSet.ops.entries()) {
    const fail = (reason: string): Result<never, ChangeSetFailure> =>
      err({ opIndex, op: op.op, reason });

    const resolve = (target: EntityRef, kind: RefKind): Result<string, string> => {
      if ('ref' in target) {
        const found = refs.get(target.ref);
        if (!found) return err(`"${target.ref}" names no ${kind} that an earlier op added.`);
        if (found.kind !== kind) return err(`"${target.ref}" is a ${found.kind}, not a ${kind}.`);
        return ok(found.id);
      }
      const exists =
        kind === 'bin'
          ? current.bins.some((b) => b.id === target.id)
          : kind === 'layer'
            ? target.id === STAGING_ID || current.layers.some((l) => l.id === target.id)
            : current.categories.some((c) => c.id === target.id);
      return exists ? ok(target.id) : err(`The layout has no ${kind} "${target.id}".`);
    };

    const remember = (ref: string | undefined, kind: RefKind, id: string): Result<void, string> => {
      if (ref === undefined) return ok(undefined);
      if (refs.has(ref)) return err(`The ref "${ref}" is used twice.`);
      refs.set(ref, { kind, id });
      return ok(undefined);
    };

    const toItems = (names: readonly string[] | undefined) =>
      names?.map((name, k) => ({ id: `item-${k + 1}`, name }));

    type Step = Result<{ layout: Layout; value: unknown; event: ChangeSetEvent }, string>;

    const pushedOut = (drawerStep: Step): string | null => {
      const pushed =
        isOk(drawerStep) &&
        (drawerStep.value.event.type === 'drawer.updated' ||
          drawerStep.value.event.type === 'drawer.outlineSet')
          ? drawerStep.value.event.payload.displacedBinIds.filter((id) => placed.has(id))
          : [];
      if (pushed.length === 0) return null;
      return pushed
        .map((id) => {
          const label = current.bins.find((b) => b.id === id)?.label.trim();
          const ref = [...refs].find(([, entry]) => entry.id === id)?.[0];
          return label ? `"${label}"` : ref !== undefined ? `{ ref: "${ref}" }` : `"${id}"`;
        })
        .join(', ');
    };

    let step: Step;
    let added: { ref: string | undefined; kind: RefKind } | null = null;
    let moved: string | null = null;

    switch (op.op) {
      case 'addBin': {
        const layer = resolve(op.layer, 'layer');
        if (isErr(layer)) return fail(layer.error);
        const category = op.category
          ? resolve(op.category, 'category')
          : ok(current.categories.at(0)?.id);
        if (isErr(category)) return fail(category.error);
        if (category.value === undefined) return fail('The layout has no category for the bin.');
        if (op.height < CONSTRAINTS.MIN_BIN_HEIGHT) return fail(tooLow(CONSTRAINTS.MIN_BIN_HEIGHT));
        const items = toItems(op.items);
        step = runStep(
          addBin,
          {
            layerId: layer.value,
            x: op.x,
            y: op.y,
            width: op.width,
            depth: op.depth,
            height: op.height,
            category: category.value,
            label: op.label ?? '',
            notes: '',
            ...(items?.length ? { items } : {}),
          },
          current,
          env
        );
        added = { ref: op.ref, kind: 'bin' };
        break;
      }
      case 'updateBin': {
        const bin = resolve(op.bin, 'bin');
        if (isErr(bin)) return fail(bin.error);
        const {
          category: categoryRef,
          items: names,
          design,
          extendToMargin,
          marginTaper,
          ...fields
        } = op.set;
        const category = categoryRef ? resolve(categoryRef, 'category') : ok(undefined);
        if (isErr(category)) return fail(category.error);
        const updates = {
          ...fields,
          ...(category.value !== undefined ? { category: category.value } : {}),
          ...(names !== undefined ? { items: toItems(names) } : {}),
          ...(design !== undefined ? { linkedDesignId: design } : {}),
        };
        const edit = marginEditOf({ extendToMargin, marginTaper });
        let margin = {};
        if (edit !== null) {
          const patch = marginUpdates(current, bin.value, updates, edit);
          if (isErr(patch)) return fail(patch.error);
          margin = patch.value;
        }
        step = runStep(
          updateBin,
          { id: bin.value, updates: { ...updates, ...margin } },
          current,
          env
        );
        const stored = current.bins.find((b) => b.id === bin.value);
        if (isErr(step) && stored !== undefined && violatesLock(stored, updates)) {
          return fail(fields.locked === true ? LOCK_AFTER_RESIZE : SIZE_LOCKED);
        }
        const link = design === null ? undefined : (design ?? linked.get(bin.value));
        const after = (next: Layout, before: Layout): string | null => {
          const updated = next.bins.find((b) => b.id === bin.value);
          if (updated === undefined) return null;
          const lowest = lowestBinHeight(
            { height: stored?.height ?? updated.height, linkedDesignId: updated.linkedDesignId },
            env.designHeightOf
          );
          return (
            (fields.height !== undefined && fields.height < lowest ? tooLow(lowest) : null) ??
            (fields.slant ? heldUpright(next, bin.value) : null) ??
            (edit === null ? null : marginShapeProblem(updated, edit)) ??
            (link === undefined ? null : linkProblem(link, updated, before))
          );
        };
        if (isErr(step) && fields.slant) {
          const rest = { ...updates, ...margin };
          const run: SlantRun = (slant, on) => {
            const next = runStep(
              updateBin,
              { id: bin.value, updates: { ...rest, slant } },
              on,
              env
            );
            return isOk(next) ? next.value.layout : null;
          };
          const checks = (next: Layout, on: Layout): boolean => after(next, on) === null;
          const problem = slantRefusal(current, bin.value, fields.slant, run, checks);
          if (problem !== null) return fail(problem);
        }
        if (isOk(step)) {
          const problem = after(step.value.layout, current);
          if (problem !== null) return fail(problem);
        }
        if (fields.width !== undefined || fields.depth !== undefined) moved = bin.value;
        if (design === null) linked.delete(bin.value);
        else if (design !== undefined) linked.set(bin.value, design);
        break;
      }
      case 'moveBin': {
        const bin = resolve(op.bin, 'bin');
        if (isErr(bin)) return fail(bin.error);
        const layer = resolve(op.layer, 'layer');
        if (isErr(layer)) return fail(layer.error);
        const stashed = current.bins.find((b) => b.id === bin.value)?.layerId === STAGING_ID;
        step =
          layer.value === STAGING_ID
            ? runStep(moveBinToStaging, { id: bin.value }, current, env)
            : stashed
              ? runStep(
                  moveBinFromStaging,
                  { id: bin.value, layerId: layer.value, x: op.x, y: op.y },
                  current,
                  env
                )
              : runStep(
                  updateBin,
                  { id: bin.value, updates: { layerId: layer.value, x: op.x, y: op.y } },
                  current,
                  env
                );
        if (layer.value !== STAGING_ID) moved = bin.value;
        break;
      }
      case 'stashBin': {
        const bin = resolve(op.bin, 'bin');
        if (isErr(bin)) return fail(bin.error);
        step = runStep(moveBinToStaging, { id: bin.value }, current, env);
        break;
      }
      case 'deleteBin': {
        const bin = resolve(op.bin, 'bin');
        if (isErr(bin)) return fail(bin.error);
        step = runStep(deleteBin, { id: bin.value }, current, env);
        break;
      }
      case 'addCategory': {
        const color =
          CATEGORY_COLOR_PALETTE[current.categories.length % CATEGORY_COLOR_PALETTE.length].color;
        step = runStep(addCategory, { name: op.name, color }, current, env);
        added = { ref: op.ref, kind: 'category' };
        break;
      }
      case 'addLayer': {
        step = runStep(addLayer, {}, current, env);
        added = { ref: op.ref, kind: 'layer' };
        break;
      }
      case 'setGridSize': {
        step = runStep(updateDrawer, { width: op.width, depth: op.depth }, current, env);
        // The command raises a size that the drawer's own shape needs, and the card must show what lands.
        const landed = isOk(step) ? step.value.layout.drawer : null;
        if (landed !== null && (landed.width !== op.width || landed.depth !== op.depth)) {
          return fail(
            `The drawer has a custom shape that needs a grid of at least ${landed.width} x ${landed.depth}. Ask the reader to edit the shape in the app first, or give a grid at least that size.${env.drawerShapes === true ? ' To replace the shape too, use setDrawerOutline with points null first, then setGridSize, then setDrawerOutline with the new shape, all in one set.' : ''}`
          );
        }
        const pushed = pushedOut(step);
        if (pushed !== null) {
          return fail(
            `The new grid leaves out ${pushed}, which an earlier op in this set placed or sized. Put setGridSize before the ops that place or size bins, so that each bin lands inside the new grid.`
          );
        }
        break;
      }
      case 'setDrawerOutline': {
        const plan = planOutline(current, op.points);
        if (isErr(plan)) return fail(plan.error);
        const { outline, measuredMm } = plan.value;
        if (measuredMm !== undefined) {
          const measured = runStep(updateDrawer, { measuredMm }, current, env);
          if (isErr(measured)) return fail(measured.error);
          current = measured.value.layout;
          events.push(measured.value.event);
        }
        step = runStep(setDrawerOutline, { outline }, current, env);
        if (isOk(step) && sameOutline(step.value.layout, current)) {
          return fail(
            current.drawer.outline === undefined
              ? 'The drawer is this rectangle already. Leave this op out.'
              : 'The drawer has this shape already. Leave this op out.'
          );
        }
        const pushed = pushedOut(step);
        if (pushed !== null) {
          return fail(
            `The drawer shape leaves out ${pushed}, which an earlier op in this set placed or sized. Put setDrawerOutline before the ops that place or size bins, so that each bin lands inside the shape.`
          );
        }
        break;
      }
      case 'setGridShift': {
        const { drawer, baseplateParams } = current;
        if (drawer.outline === undefined) {
          return fail(
            'The grid shift needs a shaped drawer, and this drawer is a rectangle. Padding sets the margins of a rectangle drawer.'
          );
        }
        if (baseplateParams?.syncWithLayout === false) {
          return fail(
            'The baseplate does not sync with the layout, so a grid shift has no effect on it. Ask the reader to turn on sync first.'
          );
        }
        const limits = drawerFrameShiftLimits(
          drawer,
          baseplateParams,
          current.gridUnitMm,
          effectiveGridUnitMmY(current)
        );
        const past = (value: number | undefined, limit: number): boolean =>
          value !== undefined && Math.abs(value) > limit;
        if (past(op.x, limits.x) || past(op.y, limits.y)) {
          return fail(
            `This drawer takes a grid shift of at most ${round(limits.x)} mm in x and ${round(limits.y)} mm in y, either way.`
          );
        }
        step = runStep(
          updateDrawer,
          {
            ...(op.x !== undefined ? { gridShiftX: op.x } : {}),
            ...(op.y !== undefined ? { gridShiftY: op.y } : {}),
          },
          current,
          env
        );
        const landed = isOk(step) ? step.value.layout.drawer : null;
        if (
          landed !== null &&
          ((op.x !== undefined && (landed.gridShiftX ?? 0) !== op.x) ||
            (op.y !== undefined && (landed.gridShiftY ?? 0) !== op.y))
        ) {
          return fail(
            `The drawer took a grid shift of ${round(landed.gridShiftX ?? 0)} x ${round(landed.gridShiftY ?? 0)} mm, not the one asked for.`
          );
        }
        const pushed = pushedOut(step);
        if (pushed !== null) {
          return fail(
            `The grid shift leaves out ${pushed}, which an earlier op in this set placed or sized. Put setGridShift before the ops that place or size bins, so that each bin lands inside the shifted grid.`
          );
        }
        break;
      }
      case 'setHalfUnitEdge': {
        const { drawer } = current;
        if (op.column !== undefined && !isFractional(drawer.width)) {
          return fail(
            `The grid is ${drawer.width} units wide, a whole number, so it has no half column. A width that ends in a half unit, such as ${halfSizeExample(drawer.width)}, has one: put setGridSize first.`
          );
        }
        if (op.row !== undefined && !isFractional(drawer.depth)) {
          return fail(
            `The grid is ${drawer.depth} units deep, a whole number, so it has no half row. A depth that ends in a half unit, such as ${halfSizeExample(drawer.depth)}, has one: put setGridSize first.`
          );
        }
        const edgeX = op.column === undefined ? undefined : op.column === 'left' ? 'start' : 'end';
        const edgeY = op.row === undefined ? undefined : op.row === 'front' ? 'start' : 'end';
        const moves =
          (edgeX !== undefined && edgeX !== (drawer.fractionalEdgeX ?? 'end')) ||
          (edgeY !== undefined && edgeY !== (drawer.fractionalEdgeY ?? 'end'));
        if (!moves) continue;
        step = runStep(
          updateDrawer,
          {
            ...(edgeX !== undefined ? { fractionalEdgeX: edgeX } : {}),
            ...(edgeY !== undefined ? { fractionalEdgeY: edgeY } : {}),
          },
          current,
          env
        );
        const pushed = pushedOut(step);
        if (pushed !== null) {
          return fail(
            `The move of the half unit leaves out ${pushed}, which an earlier op in this set placed or sized. Put setHalfUnitEdge before the ops that place or size bins, so that each bin lands inside the drawer shape.`
          );
        }
        break;
      }
      case 'setLowProfileBase': {
        if ((current.lowProfileBase === true) === op.enabled) continue;
        step = runStep(setLowProfileBase, { enabled: op.enabled }, current, env);
        break;
      }
      case 'setPrintBed': {
        const depth = op.depth === undefined || op.depth === op.width ? undefined : op.depth;
        const currentDepth = current.printBedDepth ?? current.printBedSize;
        if (current.printBedSize === op.width && currentDepth === (depth ?? op.width)) continue;
        step = runStep(
          setPrintBedSize,
          depth === undefined ? { size: op.width } : { size: op.width, depth },
          current,
          env
        );
        break;
      }
      default: {
        const _exhaustive: never = op;
        return fail(`Unknown op ${JSON.stringify(_exhaustive)}`);
      }
    }

    if (isErr(step)) return fail(step.error);
    if (added) {
      const saved = remember(added.ref, added.kind, String(step.value.value));
      if (isErr(saved)) return fail(saved.error);
      if (added.kind === 'bin') placed.add(String(step.value.value));
    }
    if (moved !== null) placed.add(moved);
    current = step.value.layout;
    events.push(step.value.event);
  }

  return ok({
    layout: current,
    events,
    refs: Object.fromEntries([...refs].map(([ref, { id }]) => [ref, id])),
  });
}
