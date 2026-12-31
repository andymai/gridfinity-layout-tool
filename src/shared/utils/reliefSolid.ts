/**
 * The closed solid of a planned relief: bars or pyramids on a thin pad.
 *
 * A run has its own frame: `t` counts squares along it, toward +X +Y, and `s`
 * goes from its right side (0) to its left side (1). A straight edge of the
 * texture cuts it upright through the middle of a square, along `t = s` or
 * `t + s = 1`, or along both where two edges meet.
 */

import type { TexturePattern } from '@/shared/types/bin';
import { QUARTER } from './reliefQuarters';
import type { ReliefPlan, ReliefRun } from './textureRelief';

export interface ReliefHeights {
  /** Underside of the pad, inside the part that carries it. */
  readonly bottomZ: number;
  /** Top of the pad, where the valleys of the texture are. */
  readonly padZ: number;
  readonly topZ: number;
}

export interface ReliefSolid {
  readonly points: readonly (readonly [number, number, number])[];
  /** Flat outlines, counter-clockwise from outside. A fan from the last corner is always valid. */
  readonly faces: readonly (readonly number[])[];
  /** The underside of the pad, which the carrying part hides. */
  readonly underside: readonly (readonly number[])[];
}

/**
 * How far in from its footprint the top of a bar starts, as a share of a square.
 * A half gives a point; the rest gives a flat top that a nozzle can print.
 */
const TOP_INSET: Record<TexturePattern, number> = { diamond: 0.5, ribs: 0.35 };

export const reliefTopInset = (pattern: TexturePattern): number => TOP_INSET[pattern];

const { ne, nw, sw, se } = QUARTER;
const MIDDLE = 0.5;

interface Spot {
  readonly t: number;
  readonly s: number;
}

interface RunEnd {
  /** The middle of its square, which is a corner where two cuts meet. */
  readonly middle: Spot;
  readonly cuts: 0 | 1 | 2;
  /** Where the end meets the right and the left side. Null where cuts take the side away. */
  readonly right: number;
  readonly left: number;
  readonly topAt: (s: number) => number;
}

const cutCount = (rising: boolean, falling: boolean): 0 | 1 | 2 =>
  rising && falling ? 2 : rising || falling ? 1 : 0;

function runStart({ first }: ReliefRun, inset: number): RunEnd {
  const rising = (first & (nw | sw)) === 0;
  const falling = (first & (sw | se)) === 0;
  return {
    middle: { t: MIDDLE, s: MIDDLE },
    cuts: cutCount(rising, falling),
    right: falling ? 1 : 0,
    left: rising ? 1 : 0,
    topAt: (s) => (rising || falling ? Math.max(rising ? s : 0, falling ? 1 - s : 0) : inset),
  };
}

function runEnd({ last, length }: ReliefRun, inset: number): RunEnd {
  const rising = (last & (ne | se)) === 0;
  const falling = (last & (ne | nw)) === 0;
  const before = length - 1;
  return {
    middle: { t: before + MIDDLE, s: MIDDLE },
    cuts: cutCount(rising, falling),
    right: before + (rising ? 0 : 1),
    left: before + (falling ? 0 : 1),
    topAt: (s) =>
      before + (rising || falling ? Math.min(rising ? s : 1, falling ? 1 - s : 1) : 1 - inset),
  };
}

/** Collects the corners and the faces of one or more plans. */
class SolidBuilder {
  readonly points: (readonly [number, number, number])[] = [];
  readonly faces: number[][] = [];
  readonly underside: number[][] = [];

  add(plan: ReliefPlan, { bottomZ, padZ, topZ }: ReliefHeights): void {
    const { x0, y0, rx, ry, runs, quarters, pattern } = plan;
    const inset = TOP_INSET[pattern];
    const shared = new Map<string, number>();
    const face = (...corners: number[]): void => {
      const outline = corners.filter((c, i) => c !== corners[(i + 1) % corners.length]);
      if (outline.length > 2) this.faces.push(outline);
    };

    for (const run of runs) {
      const { p, q } = run;
      const tops = new Map<string, number>();
      const corner = ({ t, s }: Spot, z: number, known = shared): number => {
        const [cp, cq] = [p + t - s, q - 1 + t + s];
        const key = `${cp.toFixed(3)},${cq.toFixed(3)},${z}`;
        const made = known.get(key) ?? this.points.push([x0 + cp * rx, y0 + cq * ry, z]) - 1;
        known.set(key, made);
        return made;
      };
      const pad = (spot: Spot): number => corner(spot, padZ);
      const bottom = (spot: Spot): number => corner(spot, bottomZ);

      const start = runStart(run, inset);
      const end = runEnd(run, inset);
      const besideRight = (t: number): number => quarters(p + t + 1, q + t - 1);
      const besideLeft = (t: number): number => quarters(p + t - 1, q + t + 1);
      /** The ends of a long side, and the steps where a part beside it starts or ends. */
      const side = (s: 0 | 1, from: number, to: number): Spot[] => {
        // Cuts that meet take the side away, and leave the middle of the square.
        if (from > to) return [start.middle];
        const [beside, facing] = s === 0 ? [besideRight, nw] : [besideLeft, se];
        const passes = (t: number): boolean => {
          const [before, after] = [beside(t - 1), beside(t)];
          const joined = (before & ne) !== 0 && (after & sw) !== 0;
          return (before & facing) === (after & facing) && (joined || (before & facing) === 0);
        };
        return Array.from({ length: to - from + 1 }, (_, i) => from + i)
          .filter((t) => t === from || t === to || !passes(t))
          .map((t) => ({ t, s }));
      };
      const right = side(0, start.right, end.right);
      const left = side(1, start.left, end.left);

      const topsOf = ({ cuts, topAt }: RunEnd): readonly (Spot & { readonly at: number })[] =>
        [
          ...(right[0].s === 0 ? [inset] : []),
          ...(cuts === 2 || right[0].s !== 0 || left[0].s !== 1 ? [MIDDLE] : []),
          ...(left[0].s === 1 ? [1 - inset] : []),
        ]
          .filter((s, i, all) => s !== all[i - 1])
          .map((s) => ({ s, t: topAt(s), at: corner({ s, t: topAt(s) }, topZ, tops) }));
      const [startTops, endTops] = [topsOf(start), topsOf(end)];

      if (right.length > 1) face(...right.map(pad), endTops[0].at, startTops[0].at);
      if (left.length > 1) {
        const [from, to] = [startTops, endTops].map((all) => all[all.length - 1].at);
        face(...left.map(pad).reverse(), from, to);
      }
      face(...[...endTops, ...[...startTops].reverse()].map(({ at }) => at));

      const wall = (from: Spot, to: Spot): void =>
        face(bottom(from), bottom(to), pad(to), pad(from));
      right.slice(1).forEach((to, i) => {
        if ((besideRight(right[i].t) & nw) === 0) wall(right[i], to);
      });
      left.slice(1).forEach((to, i) => {
        if ((besideLeft(left[i].t) & se) === 0) wall(to, left[i]);
      });

      /** Upright faces along the path of a cut end, below the tops that stand on it. */
      const close = (path: readonly Spot[], peaks: typeof startTops): void =>
        path.slice(1).forEach((to, i) => {
          const from = path[i];
          const between = peaks.filter(
            ({ s }) => s >= Math.min(from.s, to.s) && s <= Math.max(from.s, to.s)
          );
          const above = [
            ...(from.s === MIDDLE ? [] : [pad(from)]),
            ...between.map(({ at }) => at),
            ...(to.s === MIDDLE ? [] : [pad(to)]),
          ].reverse();
          face(bottom(from), bottom(to), ...above);
        });
      /** The slope of a whole end, and the wall below it where no square follows. */
      const slope = (from: Spot, to: Spot, peaks: typeof startTops, joined: boolean): void => {
        face(pad(from), pad(to), ...peaks.map(({ at }) => at).reverse());
        if (!joined) wall(from, to);
      };
      const lastRight = right[right.length - 1];
      const lastLeft = left[left.length - 1];
      const downTops = [...startTops].reverse();
      if (start.cuts === 0) slope(left[0], right[0], downTops, (quarters(p - 1, q - 1) & ne) !== 0);
      else close([left[0], ...(start.cuts === 2 ? [start.middle] : []), right[0]], downTops);
      const beyond = (quarters(p + run.length, q + run.length) & sw) !== 0;
      if (end.cuts === 0) slope(lastRight, lastLeft, endTops, beyond);
      else close([lastRight, ...(end.cuts === 2 ? [end.middle] : []), lastLeft], endTops);

      const below = (...spots: Spot[]): number => this.underside.push(spots.map(bottom));
      if (start.cuts === 2) below(start.middle, left[0], right[0]);
      for (let r = 0, l = 0; r < right.length - 1 || l < left.length - 1;) {
        const alongRight =
          l === left.length - 1 || (r < right.length - 1 && right[r + 1].t <= left[l + 1].t);
        const [a, b] = [right[r], left[l]];
        below(a, b, alongRight ? right[++r] : left[++l]);
      }
      if (end.cuts === 2) below(lastRight, lastLeft, end.middle);
    }
  }
}

export function reliefSolid(
  parts: readonly { readonly plan: ReliefPlan; readonly heights: ReliefHeights }[]
): ReliefSolid {
  const builder = new SolidBuilder();
  for (const { plan, heights } of parts) builder.add(plan, heights);
  return builder;
}

/** Material that the texture adds above the surface that carries it (mm³). */
export function reliefVolume(plan: ReliefPlan, padMm: number, heightMm: number): number {
  const inset = TOP_INSET[plan.pattern];
  const square = 2 * plan.rx * plan.ry;
  /** What an end takes from a bar with no ends: of its footprint, and of its height. */
  const ends = [
    { area: 0, bar: inset / 2 - (2 * inset * inset) / 3 },
    { area: 0.5, bar: (1 - inset) / 2 },
    { area: 0.75, bar: 0.75 - inset + (inset * inset) / 3 },
  ];
  /** A quarter that lies along the side of a bar, and has a cut at each end. */
  const beside = { area: 0.25, bar: 0.25 - inset / 2 + (inset * inset) / 3 };
  return plan.runs.reduce((sum, run) => {
    const [start, end] = [ends[runStart(run, inset).cuts], ends[runEnd(run, inset).cuts]];
    const { area, bar } =
      run.first === se || run.first === nw
        ? beside
        : {
            area: run.length - start.area - end.area,
            bar: run.length * (1 - inset) - start.bar - end.bar,
          };
    return sum + square * (area * padMm + bar * (heightMm - padMm));
  }, 0);
}
