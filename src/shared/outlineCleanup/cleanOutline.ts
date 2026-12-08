import { MAX_PATH_POINTS, MIN_PATH_POINTS, type PathPoint } from '@/shared/types/bin';
import { polylineCrosses } from '@/shared/utils/outlineSegments';
import { flattenPathToPolyline } from '@/shared/utils/pathCutoutOutline';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { closeRegion, type ClosedRegion } from './closeRegion';
import { InwardGauge, type GaugeWork } from './inwardDeviation';
import {
  mirrorAxis,
  mirrorRegion,
  mirrorUnion,
  type MirrorAxisKind,
  type MirrorKeep,
  type Region,
} from './mirror';
import { offsetPath } from './offsetPath';
import { fitRing, type Pt } from './runs';

export interface MirrorSetting {
  readonly axis: MirrorAxisKind;
  readonly keep: MirrorKeep;
}

export interface CleanupSettings {
  /** How far, in mm, the outline may stray from the original to lose detail; 0 keeps it all. */
  readonly simplify: number;
  /** Fit curves with handles rather than straight segments. */
  readonly curves: boolean;
  /** Square nearly square straight edges to the axes. */
  readonly straighten: boolean;
  readonly mirror: MirrorSetting | null;
  /** Radius, in mm, every inside corner is rounded to; 0 leaves them. */
  readonly roundInside: number;
  /**
   * The cleaned pocket holds the whole original: no outline moves inside it
   * and no island grows into it, as drawn or as cut, so a pocket never gets
   * tighter than its clearance. The fit then strays only outward, by about
   * `simplify`, and a squared edge sits on the outermost point it squares. A
   * mirror joins the pocket to its mirror image, whichever half
   * `mirror.keep` names, since keeping one half could cut into the other.
   */
  readonly neverInward?: boolean;
}

export const NO_CLEANUP: CleanupSettings = {
  simplify: 0,
  curves: false,
  straighten: false,
  mirror: null,
  roundInside: 0,
};

export const isNoCleanup = (s: CleanupSettings): boolean =>
  s.simplify === 0 && !s.curves && !s.straighten && s.mirror === null && s.roundInside === 0;

export interface CleanedOutline {
  readonly path: PathPoint[];
  readonly holes: PathPoint[][];
}

/**
 * How far, in mm, an outline fitted for editing may stray from the dense one it
 * replaces: a scan on import, a stretch of edge after a drag. Well inside the
 * 0.4 mm scan clearance, so the fit never decides whether a tool fits.
 */
export const EDIT_FIT_MM = 0.1;

/** Finest fit, in mm, once any step has reshaped the outline. */
const FLOOR_MM = 0.02;
/** Each retry for a ring over the point limit, or one that crosses itself, loosens the fit this much. */
const LOOSEN = 1.5;
const MAX_LOOSENINGS = 12;

/** Whether a ring crosses itself as drawn or as the builder cuts it. */
const crosses = (ring: readonly PathPoint[]): boolean =>
  polylineCrosses(flattenPath(ring)) || polylineCrosses(flattenPathToPolyline(ring));

/**
 * A curve fitted at a fine tolerance to a noisy edge can loop back over
 * itself, and the builder cuts a ring that crosses itself as its box. A ring
 * that crosses is fitted again with lines where its curves could loop, which
 * keeps the tolerance, and then looser until it does not cross. A fit that
 * holds the original leaves the check to `holding`.
 */
function fitWithin(
  ring: readonly Pt[],
  tolerance: number,
  settings: CleanupSettings,
  axisAngle: number,
  keep: 'outside' | 'inside' | undefined
): PathPoint[] | null {
  const hold = keep !== undefined;
  let loopFree = hold;
  let t = tolerance;
  for (let i = 0; i <= MAX_LOOSENINGS;) {
    const path = fitRing(ring, {
      tolerance: t,
      curves: settings.curves,
      axisAngle: settings.straighten ? axisAngle : null,
      window: Math.max(1, 3 * t),
      keep,
      loopFree,
    });
    if (path.length <= MAX_PATH_POINTS) {
      if (path.length < MIN_PATH_POINTS) return null;
      if (hold || !crosses(path)) return path;
      if (!loopFree) {
        loopFree = true;
        continue;
      }
    }
    t *= LOOSEN;
    i++;
  }
  return null;
}

/** Each rounding already made, keyed by every setting that shaped what it rounded. */
export type RoundingCache = Map<string, ClosedRegion | null>;

/** Flattening step for a fitted outline about to be rounded, in mm. */
const ROUNDING_STEP_MM = 0.05;

function fitRegion(
  region: Region,
  tolerance: number,
  settings: CleanupSettings,
  axisAngle: number
): CleanedOutline | null {
  // Holding the original, a squared edge keeps to the pocket's side of what
  // it squares: out past an outline, in past an island.
  const hold = settings.neverInward === true;
  const path = fitWithin(
    region.outline,
    tolerance,
    settings,
    axisAngle,
    hold ? 'outside' : undefined
  );
  if (!path) return null;
  const holes = region.holes
    .map((hole) => fitWithin(hole, tolerance, settings, axisAngle, hold ? 'inside' : undefined))
    .filter((hole): hole is PathPoint[] => hole !== null);
  return { path, holes };
}

/** Shortfall, in mm, that still counts as holding the original: rounding, not a fit. */
const HOLD_MM = 1e-4;
/** Pushes out before a cleaned pocket that still falls short gives up. */
const MAX_PUSHES = 12;
/** Least share of a push assumed to come through, which caps the next push at 8 times the shortfall. */
const MIN_THROUGH = 0.125;
/** Shares of `simplify` a fit that holds the original is tried at, in turn. */
const HOLD_FIT_SHARES = [0.5, 1];

function polygonArea(ring: readonly Pt[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** `cleaned` grown by `d` mm: its outline out, its islands in, an island that closes up gone. */
function grown(cleaned: CleanedOutline, d: number): CleanedOutline {
  const holes = cleaned.holes.flatMap((hole) => {
    const shrunk = offsetPath(hole, -d);
    const before = polygonArea(flattenPath(hole));
    const after = polygonArea(flattenPath(shrunk));
    return Math.sign(after) === Math.sign(before) && Math.abs(after) > 1e-6 ? [shrunk] : [];
  });
  return { path: offsetPath(cleaned.path, d), holes };
}

/**
 * `cleaned` pushed out just far enough to hold all of `original`. The push is
 * the same everywhere, so squared edges stay square and every curve keeps its
 * shape. An offset curve can fall short of the true offset, so the push grows
 * by what is still short, scaled by how much of the last push came through,
 * each time from the fitted outline.
 *
 * An island that crosses itself is dropped, which only grows the pocket.
 * Null when it cannot get there: an outline that crosses itself has no
 * inside to measure, and a push that leaves more short than before means it
 * folds over itself somewhere, where pushing further only folds it more.
 */
function holding(
  fitted: CleanedOutline,
  original: Region,
  work: GaugeWork | undefined
): CleanedOutline | null {
  const cleaned = { path: fitted.path, holes: fitted.holes.filter((hole) => !crosses(hole)) };
  if (crosses(cleaned.path)) return null;
  const gauge = new InwardGauge(original, work);
  let push = 0;
  let before = { push: 0, short: Infinity };
  for (let i = 0; i <= MAX_PUSHES; i++) {
    const current = push > 0 ? grown(cleaned, push) : cleaned;
    const short = gauge.measure(current);
    if (short <= HOLD_MM) {
      if (crosses(current.path)) return null;
      return { path: current.path, holes: current.holes.filter((hole) => !crosses(hole)) };
    }
    if (short >= before.short) return null;
    // Of the last push, the share that the shortfall went down by.
    const through =
      Number.isFinite(before.short) && push > before.push
        ? (before.short - short) / (push - before.push)
        : 1;
    before = { push, short };
    push += short / Math.min(1, Math.max(MIN_THROUGH, through)) + HOLD_MM;
  }
  return null;
}

/**
 * `region` cleaned up: mirrored, then each ring fitted corner to corner as
 * straight segments or curves, square edges squared to axes at `axisAngle`,
 * and last its inside corners rounded and the result fitted again. Rounding
 * comes after the fit so it rounds the outline's real corners, not every dip
 * in a traced edge's noise. Every step starts from the rings it is given, so
 * a caller that keeps the original and re-runs on each change never
 * compounds one fit on another. Null when the steps leave no pocket, or,
 * with `neverInward`, when no outline that holds the original comes out.
 *
 * `rounded` keeps the roundings already made of this one `region`, for a
 * caller re-running on every step of a slider: the raster close is slow.
 */
export function cleanOutline(
  region: Region,
  settings: CleanupSettings,
  axisAngle = 0,
  rounded?: RoundingCache,
  work?: GaugeWork
): CleanedOutline | null {
  if (!settings.neverInward) return cleanSteps(region, settings, axisAngle, rounded, 1).cleaned;
  // Holding the original, the fit strays half as far either way first, and
  // the push that follows takes up the inward half, so the outline ends up
  // between the original and `simplify` outside it. A finer fit to a noisy
  // outline can fold where a coarser one does not, so the full fit follows.
  let tried = -1;
  for (const share of HOLD_FIT_SHARES) {
    const tolerance = Math.max(settings.simplify * share, FLOOR_MM);
    if (tolerance === tried) continue;
    tried = tolerance;
    const steps = cleanSteps(region, settings, axisAngle, rounded, share);
    const held = steps.cleaned && holding(steps.cleaned, steps.target, work);
    if (held) return held;
  }
  return null;
}

/**
 * The steps, and the region they started fitting from: the original, or its
 * union with its mirror image, which holds the original too.
 */
function cleanSteps(
  region: Region,
  settings: CleanupSettings,
  axisAngle: number,
  rounded: RoundingCache | undefined,
  share: number
): { cleaned: CleanedOutline | null; target: Region } {
  const hold = settings.neverInward === true;
  let current = region;
  if (settings.mirror) {
    const axis = mirrorAxis(current.outline, settings.mirror.axis);
    const mirrored = hold
      ? mirrorUnion(current, axis)
      : mirrorRegion(current, axis, settings.mirror.keep);
    if (!mirrored) return { cleaned: null, target: region };
    current = mirrored;
  }
  const done = (cleaned: CleanedOutline | null) => ({ cleaned, target: current });
  const simplify = settings.simplify * share;
  const fitted = fitRegion(current, Math.max(simplify, FLOOR_MM), settings, axisAngle);
  if (!fitted || settings.roundInside <= 0) return done(fitted);

  const key = JSON.stringify({ ...settings, axisAngle, share });
  let closed = rounded?.get(key);
  if (closed === undefined) {
    const dense = {
      outline: flattenPath(fitted.path, ROUNDING_STEP_MM),
      holes: fitted.holes.map((hole) => flattenPath(hole, ROUNDING_STEP_MM)),
    };
    closed = closeRegion(dense, settings.roundInside);
    rounded?.set(key, closed);
  }
  if (!closed) return done(null);
  return done(fitRegion(closed.region, Math.max(simplify, closed.pixel), settings, axisAngle));
}
