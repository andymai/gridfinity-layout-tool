import { CONSTRAINTS } from '@/core/constants';
import { getUserMessage, isOk } from '@/core/result';
import { assignDrawers, unitFits } from '@/shared/plan/assignDrawers';
import type { DrawerSpace, DrawerUnit, LeftReason } from '@/shared/plan/assignDrawers';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import type { PlanResult } from '@/shared/plan/buildPlanLayout';
import { PLAN_LIMITS, mcpPlanInput } from '@/shared/plan/planInput';
import type { PlanInput } from '@/shared/plan/planInput';
import { planLinkUrl } from '@/shared/plan/planLink';
import type { PlanMapSource } from '@/shared/plan/planMapView';
import { PLAN_DRAWERS_LIMITS } from '../contract/planDrawers';
import type { PlanDrawersData, PlanDrawersInput } from '../contract/planDrawers';
import type { ToolContext, ToolOutput } from '../contract/tool';
import { STASH_REASONS, noLipLines } from './planLayout';

export interface PlanDrawersOutput extends ToolOutput<PlanDrawersData> {
  /** One map for each drawer with a bin, in the order of the drawers. */
  readonly maps: readonly { readonly name: string; readonly map: PlanMapSource }[];
}

const LEFT: Readonly<Record<LeftReason, string>> = {
  'too-tall': 'taller than each drawer that it can go in',
  'too-large': 'larger than the floor of each drawer that it can go in',
  'no-room': 'no drawer has the room',
};

type Bin = PlanDrawersInput['bins'][number];
interface Unit extends DrawerUnit {
  readonly bin: Bin;
}

const refused = (content: string): PlanDrawersOutput => ({ isError: true, content, maps: [] });

function drawerPlan(input: PlanDrawersInput, at: number, units: readonly Unit[]): PlanInput {
  const { name, ...space } = input.drawers[at];
  const title = input.title === undefined ? name : `${input.title}: ${name}`;
  const bins: PlanInput['bins'] = [];
  for (const { bin } of units) {
    const { drawer: _drawer, count: _count, ...one } = bin;
    const last = bins.at(-1);
    const { count: lastCount = 1, ...lastOne } = last ?? { count: 0 };
    if (last !== undefined && JSON.stringify(lastOne) === JSON.stringify(one)) {
      bins[bins.length - 1] = { ...one, count: lastCount + 1 };
    } else bins.push(one);
  }
  return {
    title: title.slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
    ...space,
    // A bin in half units turns half units on for its drawer, so every drawer
    // gets them: the grid that shares the bins is then the grid of each plan.
    ...(halfUnits(input) ? { halfGrid: true } : {}),
    ...(input.categories === undefined ? {} : { categories: input.categories }),
    ...(input.bed === undefined ? {} : { bed: input.bed }),
    bins,
  };
}

const halfUnits = (input: PlanDrawersInput): boolean =>
  input.bins.some((bin) => !Number.isInteger(bin.width) || !Number.isInteger(bin.depth));

// The plan names a stashed bin by its label only, and labels can repeat, so
// the units that the plan did not place are what is left of the list.
function unplaced(list: readonly Unit[], plan: PlanResult | null): Unit[] {
  // A unit that names its drawer cannot move, and a unit that may not turn fits
  // fewer drawers, so each takes a placed bin before its free twin.
  const left = [...list].sort(
    (a, b) =>
      Number(b.drawer !== undefined) - Number(a.drawer !== undefined) ||
      Number(b.turn === false) - Number(a.turn === false)
  );
  for (const bin of plan?.placed ?? []) {
    const at = left.findIndex(
      (unit) =>
        unit.label === bin.label &&
        unit.height === bin.height &&
        ((unit.width === bin.width && unit.depth === bin.depth) ||
          (unit.turn !== false && unit.width === bin.depth && unit.depth === bin.width))
    );
    if (at >= 0) left.splice(at, 1);
  }
  return left;
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

export function runPlanDrawers(input: PlanDrawersInput, context: ToolContext): PlanDrawersOutput {
  const spaces: DrawerSpace[] = [];
  for (const [at, drawer] of input.drawers.entries()) {
    const empty = mcpPlanInput.safeParse(drawerPlan(input, at, []));
    if (!empty.success) {
      return refused(`Drawer "${drawer.name}": ${empty.error.issues[0].message}`);
    }
    const built = buildPlanLayout(empty.data);
    if (!isOk(built)) return refused(`Drawer "${drawer.name}": ${getUserMessage(built.error)}`);
    const { width, depth, height } = built.value.layout.drawer;
    spaces.push({ name: drawer.name, width, depth, height });
  }
  const units: Unit[] = input.bins.flatMap((bin) =>
    Array.from({ length: bin.count ?? 1 }, () => ({
      label: bin.label,
      width: bin.width,
      depth: bin.depth,
      height: bin.height,
      category: bin.category,
      use: bin.use,
      drawer: bin.drawer,
      turn: bin.turn,
      bin,
    }))
  );
  const assigned = assignDrawers(spaces, units, input.categories ?? []);
  const held = assigned.byDrawer.map((indexes) => indexes.map((index) => units[index]));
  const build = (at: number, list: readonly Unit[]): PlanResult | null => {
    const built = buildPlanLayout(drawerPlan(input, at, list));
    return isOk(built) ? built.value : null;
  };
  const plans = held.map((list, at) => build(at, list));

  // A drawer's floor can have the area and still not take every bin. Such a
  // bin tries the other drawers, and moves only where the plan then places it.
  let moves = 0;
  for (let from = 0; from < held.length && moves < PLAN_DRAWERS_LIMITS.MOVES_MAX; from++) {
    let movedOut = false;
    for (const unit of unplaced(held[from], plans[from])) {
      if (unit.drawer !== undefined) continue;
      for (let to = 0; to < held.length && moves < PLAN_DRAWERS_LIMITS.MOVES_MAX; to++) {
        const before = plans[to];
        if (to === from || before === null || !unitFits(unit, spaces[to])) continue;
        if (held[to].length >= PLAN_LIMITS.BINS_MAX) continue;
        moves++;
        const after = build(to, [...held[to], unit]);
        if (after === null || after.stashed.length > before.stashed.length) continue;
        held[to] = [...held[to], unit];
        plans[to] = after;
        held[from] = held[from].filter((one) => one !== unit);
        movedOut = true;
        break;
      }
    }
    if (movedOut) plans[from] = build(from, held[from]);
  }

  const drawers: PlanDrawersData['drawers'] = [];
  const maps: { name: string; map: PlanMapSource }[] = [];
  const lines: string[] = [];
  for (const [at, plan] of plans.entries()) {
    const { name } = input.drawers[at];
    const url = plan === null ? null : planLinkUrl(context.origin, drawerPlan(input, at, held[at]));
    if (plan === null || url === null || !isOk(url)) {
      return refused(
        `The plan of drawer "${name}" is too large for a link. Shorten the labels and item lists, or give the drawer fewer bins.`
      );
    }
    const grid = { width: plan.layout.drawer.width, depth: plan.layout.drawer.depth };
    const high = Math.round(plan.layout.drawer.height * 100) / 100;
    const bins = plan.placed.map(({ label, x, y, width, depth, color }) => ({
      label,
      x,
      y,
      width,
      depth,
      color,
    }));
    const stashed = plan.stashed.map((bin) => ({
      label: bin.label,
      reason: STASH_REASONS[bin.reason],
    }));
    const used = bins.reduce((sum, bin) => sum + bin.width * bin.depth, 0);
    drawers.push({
      name,
      title: plan.layout.name,
      grid,
      heightUnits: high,
      bins,
      stashed,
      freeCells: grid.width * grid.depth - used,
      link: url.value,
    });
    if (bins.length > 0) {
      maps.push({ name, map: { grid, bins: bins.map((bin) => ({ ...bin, layer: 1 })) } });
    }
    lines.push(
      `Drawer "${name}", a ${grid.width} x ${grid.depth} unit grid, ${high} height units high: ${plural(bins.length, 'bin', 'bins')}${bins.length > 0 ? ` (${[...new Set(bins.map((bin) => bin.label))].join(', ')})` : ''}.${stashed.length > 0 ? ` In its stash, not placed: ${stashed.map((bin) => `${bin.label} (${bin.reason})`).join('; ')}.` : ''}`
    );
  }
  const left = assigned.left.map(({ unit, reason }) => ({
    label: units[unit].label,
    reason: LEFT[reason],
  }));
  if (left.length > 0) {
    lines.push(`In no drawer: ${left.map((bin) => `${bin.label} (${bin.reason})`).join('; ')}.`);
  }
  const splitCategories = (input.categories ?? []).flatMap((category) => {
    const inDrawers = input.drawers
      .filter((_, at) =>
        held[at].some((unit) => unit.category?.toLowerCase() === category.toLowerCase())
      )
      .map((drawer) => drawer.name);
    return inDrawers.length > 1 ? [{ category, drawers: inDrawers }] : [];
  });
  if (splitCategories.length > 0) {
    lines.push(
      `No drawer held each of these categories whole: ${splitCategories.map((split) => `${split.category} (${split.drawers.join(', ')})`).join('; ')}.`
    );
  }
  lines.push(
    ...noLipLines(
      plans.flatMap((plan, at) =>
        plan === null ? [] : [{ layout: plan.layout, bins: drawerPlan(input, at, held[at]).bins }]
      )
    )
  );
  lines.push(
    'Each drawer has its own link. The tool places each bin on the bottom layer. For a drawer with stacked bins, call plan_layout with its bins.'
  );
  return {
    isError: false,
    content: lines.join('\n'),
    maps,
    data: { drawers, left, splitCategories },
  };
}
