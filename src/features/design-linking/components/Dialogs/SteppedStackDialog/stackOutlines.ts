import type { BinParams } from '@/features/bin-designer';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import { lowFrontCorners, resolveLowFront } from '@/shared/utils/lowFrontPlan';

type Point = readonly [x: number, z: number];

interface Foot {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
}

interface BinOutline {
  readonly body: readonly Point[];
  readonly feet: readonly Foot[];
}

export interface StackOutlines {
  /** From the bottom of the stack up, in mm, with the backs in line on the right. */
  readonly outlines: readonly BinOutline[];
  readonly widthMm: number;
  readonly heightMm: number;
}

const FOOT_INSET_MM = 2.5;

/** The side view of each bin, from the profile that the generator cuts. */
export function stackOutlines(bins: readonly BinParams[]): StackOutlines {
  const plans = bins.flatMap((params) => {
    const plan = resolveLowFront(params);
    return plan ? [{ params, plan }] : [];
  });
  const widthMm = Math.max(0, ...plans.map(({ plan }) => plan.spanMm));
  let bottom = 0;
  let heightMm = 0;
  const outlines = plans.map(({ params, plan }): BinOutline => {
    const x0 = widthMm - plan.spanMm;
    const footMm = socketHeightMm(params.base.lowProfile);
    const z0 = bottom + footMm;
    const { ledge, knee, rim } = lowFrontCorners(plan);
    const alongX = plan.side === 'left' || plan.side === 'right';
    const cells = Math.max(1, Math.floor(alongX ? params.width : params.depth));
    const pitch = plan.spanMm / cells;
    const profile: Point[] = [
      [0, 0],
      [0, plan.sillZ],
      ledge,
      knee,
      rim,
      [plan.spanMm, plan.rimZ],
      [plan.spanMm, 0],
    ];
    const outline: BinOutline = {
      body: profile.map(([d, z]) => [x0 + d, z0 + z] as const),
      feet: Array.from({ length: cells }, (_, i) => ({
        x: x0 + i * pitch + FOOT_INSET_MM,
        z: bottom,
        width: pitch - 2 * FOOT_INSET_MM,
        height: footMm,
      })),
    };
    heightMm = z0 + plan.rimZ;
    bottom = z0 + plan.wallTopZ;
    return outline;
  });
  return { outlines, widthMm, heightMm };
}
