import type { PlanView } from '@/agent/contract';

function isEmptyDrawer(plan: PlanView): boolean {
  return plan.bins.length === 0 && plan.stashed.length === 0;
}

export function planCaption(plan: PlanView): string {
  const grid = `${plan.grid.width} × ${plan.grid.depth} units`;
  if (isEmptyDrawer(plan)) return `${grid} · empty drawer`;
  const parts = [grid, `${plan.bins.length} ${plan.bins.length === 1 ? 'bin' : 'bins'}`];
  if (plan.stashed.length > 0) parts.push(`${plan.stashed.length} in the stash`);
  return parts.join(' · ');
}

export function planOpenLabel(plan: PlanView): string {
  return isEmptyDrawer(plan) ? 'Open this drawer' : 'Open in the layout editor';
}

// Read by a screen reader in place of the drawing, which it reads as one image.
export function planDescription(plan: PlanView): string[] {
  const units = (width: number, depth: number): string => `${width} × ${depth} units`;
  return [
    ...plan.bins.map(
      (bin) =>
        `${bin.label}: ${units(bin.width, bin.depth)}, ${bin.x} across and ${bin.y} back from the front-left corner${bin.layer > 1 ? `, on layer ${bin.layer}` : ''}.`
    ),
    ...plan.stashed.map((bin) => `${bin.label}: in the stash, ${bin.reason}.`),
  ];
}
