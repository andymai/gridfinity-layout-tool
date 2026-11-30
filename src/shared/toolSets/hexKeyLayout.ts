import type { OutlineRing } from '@/shared/utils/cutoutOutline';
import type { HexKeySizeEntry } from './catalog';
import type { LaidOutSet, LaidOutTool, LayoutContext } from './generateToolSet';
import { hexKeyOutline, hexKeyStraightFrom } from './hexKeyOutline';
import { closerThan } from './nestLayout';

const STEP_MM = 1;
const REFINE_STEPS = 8;
const MAX_PUSH_MM = 100;
/** Keys further in than this sit behind a nearer one and cannot touch a new key. */
const NEIGHBOURS = 3;
/**
 * Columns for the engraved sizes past the tips. Rows of the smallest keys sit
 * closer than a size is tall, so neighbours take turns across the columns: the
 * largest engraving spans four rows of the smallest keys.
 */
const LABEL_COLUMNS = 5;

interface Nested {
  readonly entry: HexKeySizeEntry;
  /** The outside corner sits at (corner, corner). */
  readonly corner: number;
  readonly ring: OutlineRing;
}

/** The lowest `t` from `start` up where `fits` holds; fits only gain as `t` grows. */
function lowestFit(fits: (t: number) => boolean, start: number): number {
  if (fits(start)) return start;
  let tight = start;
  let ok = start + STEP_MM;
  while (ok < start + MAX_PUSH_MM && !fits(ok)) {
    tight = ok;
    ok += STEP_MM;
  }
  for (let i = 0; i < REFINE_STEPS; i++) {
    const mid = (tight + ok) / 2;
    if (fits(mid)) ok = mid;
    else tight = mid;
  }
  return ok;
}

/**
 * Hex keys nested L inside L, the largest outside: each key's corner sits in
 * the bend of the key around it, so the set takes little more than the largest
 * key's own footprint. Turning keys head to tail does not nest them, because a
 * short arm stands across the next key's long arm. Each size goes past its long
 * arm's tip.
 */
export function layOutHexKeys(
  entries: readonly HexKeySizeEntry[],
  ctx: LayoutContext
): LaidOutSet | null {
  const nested: Nested[] = [];
  for (const entry of [...entries].reverse()) {
    const ring = hexKeyOutline(entry);
    if (!ring) continue;
    const outer = nested.at(-1);
    if (!outer) {
      nested.push({ entry, corner: 0, ring });
      continue;
    }
    const neighbours = nested.slice(-NEIGHBOURS).map((n) => n.ring);
    const at = (t: number): OutlineRing => ring.map(([x, y]) => [x + t, y + t]);
    const corner = lowestFit(
      (t) => neighbours.every((other) => !closerThan(other, at(t), ctx.gap)),
      outer.corner + outer.entry.acrossCornersMm + ctx.gap
    );
    nested.push({ entry, corner, ring: at(corner) });
  }
  if (nested.length === 0) return null;

  const arms = nested.map((n) => ({
    tip: n.corner + n.entry.longArmMm,
    y: n.corner + n.entry.acrossCornersMm / 2,
    half: n.entry.acrossCornersMm / 2,
  }));
  // Each size's own start follows the tips nearest it, so a column clears its
  // neighbours' with a second gap to spare.
  const columnStep = ctx.widestLabelMm + 2 * ctx.labelGap;
  const tools = nested
    .map((n, i): LaidOutTool => {
      const { y } = arms[i];
      return {
        key: n.entry.key,
        ring: n.ring,
        cutDepth: n.entry.acrossCornersMm,
        // Past every tip the size would sit beside, so it clears the
        // neighbouring arms and follows the tips' line.
        labelSpots: (size) => {
          const reach = size.depth / 2 + ctx.labelGap;
          const left =
            Math.max(...arms.filter((a) => Math.abs(a.y - y) < reach + a.half).map((a) => a.tip)) +
            ctx.labelGap;
          return Array.from({ length: LABEL_COLUMNS }, (_, c): [number, number] => [
            left + c * columnStep + size.width / 2,
            y,
          ]);
        },
      };
    })
    .reverse();
  return { tools, channel: ctx.wantsChannel ? channelAcross(nested, ctx) : null };
}

/**
 * A channel across every long arm where it runs straight: upright when they
 * share a stretch, else tilted from the outermost arm's middle to the
 * innermost's, since each key nests further along than the one around it.
 * It reaches down beside the thickest key, and so under the thin ones.
 */
function channelAcross(nested: readonly Nested[], ctx: LayoutContext): LaidOutSet['channel'] {
  const arms = nested.map((n) => ({
    lo: n.corner + hexKeyStraightFrom(n.entry),
    hi: n.corner + n.entry.longArmMm,
    y: n.corner + n.entry.acrossCornersMm / 2,
    half: n.entry.acrossCornersMm / 2,
  }));
  const outer = arms[0];
  const inner = arms[arms.length - 1];
  const top = inner.y + inner.half;
  const underMm = Math.max(...nested.map((n) => n.entry.acrossCornersMm));
  const lo = Math.max(...arms.map((a) => a.lo));
  const hi = Math.min(...arms.map((a) => a.hi));
  if (hi - lo >= ctx.channelMm.min) {
    const mid = (lo + hi) / 2;
    return { from: [mid, 0], to: [mid, top], width: Math.min(ctx.channelMm.max, hi - lo), underMm };
  }

  const fromX = (outer.lo + outer.hi) / 2;
  const slope = inner.y === outer.y ? 0 : ((inner.lo + inner.hi) / 2 - fromX) / (inner.y - outer.y);
  const xAt = (y: number): number => fromX + slope * (y - outer.y);
  // A tilted channel cuts each arm longer than it is wide, and shifts across the arm's width.
  const stretch = Math.hypot(1, slope);
  const width = Math.min(
    ctx.channelMm.max,
    ...arms.map(
      (a) => (2 * (Math.min(xAt(a.y) - a.lo, a.hi - xAt(a.y)) - Math.abs(slope) * a.half)) / stretch
    )
  );
  if (width < ctx.channelMm.min) return null;
  // A tilted slot's round ends reach past its axis ends, so the ends' centres
  // sit a radius inside the outermost and innermost arms.
  const r = width / 2;
  const low = r;
  const high = Math.max(low, top - r);
  const ux = slope / stretch;
  const uy = 1 / stretch;
  return {
    from: [xAt(low) - r * ux, low - r * uy],
    to: [xAt(high) + r * ux, high + r * uy],
    width,
    underMm,
  };
}
