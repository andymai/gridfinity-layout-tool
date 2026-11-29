import { CONSTRAINTS } from '@/core/constants';
import {
  MAX_DRAWER_MM,
  MIN_DRAWER_MM,
  MIN_WHOLE_DRAWER_MM,
  MM_PER_INCH,
  drawerLink,
  formatMm,
  planDrawer,
} from '@/shared/plan/drawerPlan';
import type { DrawerSize, GridFit } from '@/shared/plan/drawerPlan';
import type { DrawerFitInput } from '../contract/drawerFit';
import type { DrawerFitOutput, ToolContext } from '../contract/tool';

function noWholeGrid(size: DrawerSize): string {
  const under = [
    ...(size.widthMm < MIN_WHOLE_DRAWER_MM ? ['the width'] : []),
    ...(size.depthMm < MIN_WHOLE_DRAWER_MM ? ['the depth'] : []),
  ].join(' and ');
  return `No whole-unit grid fits: one grid unit is ${MIN_WHOLE_DRAWER_MM} mm, more than ${under} of the drawer.`;
}

function describeFit(name: string, fit: GridFit): string {
  return (
    `${name}: ${fit.width} x ${fit.depth} units (${formatMm(fit.gridWidthMm)} x ${formatMm(fit.gridDepthMm)} mm), ` +
    `spare room ${formatMm(fit.freeWidthMm)} mm in width and ${formatMm(fit.freeDepthMm)} mm in depth.`
  );
}

export function runDrawerFit(input: DrawerFitInput, context: ToolContext): DrawerFitOutput {
  const scale = input.unit === 'in' ? MM_PER_INCH : 1;
  // Rounded to 0.1 mm before the fit, as the docs calculator's toMm does: the
  // drawer link carries the rounded size, so the app then plans the same grid
  // that the answer names.
  const toMm = (value: number): number => Math.round(value * scale * 10) / 10;
  const size = {
    widthMm: toMm(input.widthMm),
    depthMm: toMm(input.depthMm),
    ...(input.heightMm === undefined ? {} : { heightMm: toMm(input.heightMm) }),
  };
  const { MEASURED_MM_MIN, MEASURED_MM_MAX } = CONSTRAINTS;
  if (
    size.heightMm !== undefined &&
    !(size.heightMm >= MEASURED_MM_MIN && size.heightMm <= MEASURED_MM_MAX)
  ) {
    return {
      isError: true,
      content: `The app takes a drawer height from ${MEASURED_MM_MIN} mm to ${MEASURED_MM_MAX} mm. Leave the height out, or give one in that range.`,
      drawerLink: null,
    };
  }
  const plan = planDrawer(size);
  if (!plan) {
    return {
      isError: true,
      content: `The app's grid takes drawers from ${MIN_DRAWER_MM} mm (${CONSTRAINTS.GRID_MIN} unit, with Half-grid mode) to ${MAX_DRAWER_MM} mm (${CONSTRAINTS.GRID_MAX} units) on each side. ${formatMm(size.widthMm)} x ${formatMm(size.depthMm)} mm is outside that range.`,
      drawerLink: null,
    };
  }
  const lines = [
    `Drawer: ${[size.widthMm, size.depthMm, size.heightMm]
      .filter((v) => v !== undefined)
      .map(formatMm)
      .join(' x ')} mm.`,
    plan.grid ? describeFit('Whole-unit grid', plan.grid) : noWholeGrid(size),
    plan.half
      ? `${describeFit('Half-unit grid', plan.half)} It needs Half-grid mode.`
      : 'A half-unit grid fits no tighter.',
  ];
  if (size.heightMm !== undefined) {
    lines.push(
      plan.stacks.length > 0
        ? `Tallest bins under ${formatMm(size.heightMm)} mm with the default baseplate: ${plan.stacks
            .map((s) =>
              s.count === 1
                ? `one bin: ${s.units} units (${formatMm(s.totalMm)} mm)`
                : `stacks of ${s.count}: ${s.units} units each (${formatMm(s.totalMm)} mm in all)`
            )
            .join('; ')}.`
        : `No bin of 2 units or more fits under ${formatMm(size.heightMm)} mm.`
    );
  }
  return {
    isError: false,
    content: lines.join('\n'),
    drawerLink: plan.grid ? drawerLink(context.origin, size) : null,
  };
}
