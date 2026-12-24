/**
 * Cross-section shape of an outer-wall taper for drawer-fit "curved" bins
 *. Lives in core alongside {@link OverhangConfig} so both the placed-bin
 * `Bin.marginTaper` and the bin-designer `WallTaperConfig` share one source.
 */
export const WALL_TAPER_PROFILES = ['chamfer', 'fillet', 'draft'] as const;

/**
 * `draft` leans the whole wall at an angle from the base to the rim, to follow
 * a case or drawer whose walls are drafted. It builds as a full-height chamfer.
 */
export type WallTaperProfile = (typeof WALL_TAPER_PROFILES)[number];

export interface WallTaperSides {
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
}

/**
 * Bottom-band taper on the outer wall for drawer-fit "curved" bins.
 *
 * The wall is full-width at the rim; over `bandHeight` it angles inward,
 * insetting each side by up to that side's overhang so the base returns toward
 * the nominal footprint (never below it). `profile` + `bandHeight` are shared;
 * per-side magnitude is the base inset (chamfer) or radius (fillet); 0 = that
 * side stays vertical.
 *
 * Stored rim-anchored, authored base-anchored: the designer panel presents this
 * as a `flare` added on top of a base overhang and writes `overhang = base +
 * flare`, `taper = flare`. The per-side clamp against overhang therefore never
 * binds in practice — it enforces "the base never drops below nominal", which
 * the additive form satisfies by construction.
 */
export interface WallTaperConfig {
  /** Absent (legacy) → enabled is inferred from any non-zero side. */
  readonly enabled?: boolean;
  readonly profile: WallTaperProfile;
  /** How far up the wall the taper rises, in mm (clamped to wall height at build). */
  readonly bandHeight: number;
  /** Per-side magnitude, mm (>= 0). Chamfer: base inset. Fillet: radius. */
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
  /**
   * Draft only: the authored lean of each side, in degrees from vertical. The
   * mm sides above are derived from it and the wall height by `withSyncedWallDraft`,
   * so every reader of the mm keeps working and a height change keeps the angle.
   */
  readonly angleDeg?: WallTaperSides;
}

/**
 * Per-side outward expansion of a bin body, in mm.
 *
 * Each side grows the outer wall (and stacking lip) outward by the given
 * amount so the bin can fill a gap that an integral grid can't express — the
 * centering slack a drawer leaves, or the remainder when a span is divided
 * into pieces that aren't whole grid units. The base sockets/feet stay at the
 * nominal footprint, leaving a flat bottom under the overhang region: the
 * overhang does not protrude downward to fill an empty grid square.
 *
 * Values are outward-only (>= 0). All-zero (or omitted) means no overhang and
 * the bin uses the standard rectangle path with no geometry change.
 *
 * Coordinate convention matches the grid: `left`/`right` are -X/+X,
 * `front`/`back` are -Y/+Y.
 *
 * Lives in core rather than the designer because it describes both an authored
 * design parameter (`BinParams.overhang`) and a per-placement override
 * (`Bin.overhang`); `@/features/bin-designer/types` re-exports it so designer
 * code keeps its local import path.
 */
export interface OverhangConfig {
  /** Absent (legacy designs) → enabled is inferred from any non-zero side. */
  readonly enabled?: boolean;
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
  /**
   * When true, add grid-aligned gridfinity feet under the overhang region
   * (clipped feet in any strip/corner wide enough to print; flat elsewhere).
   * When false (default), the overhang has a flat bottom — feet stay at the
   * nominal footprint.
   *
   * Compatibility rule: these feet seat in an over-tiled baseplate's edge
   * pockets only when the per-side overhang equals the baseplate's per-side
   * padding (and the bin sits against that wall). Both use the same `frameCells`
   * layout, and the foot is `CLEARANCE` smaller than the pocket — see
   * `overtileFit.scenario.test.ts`.
   */
  readonly feet?: boolean;
  /**
   * Optional bottom-band taper on the outer wall. Insets within the
   * overhang region only — the base never goes below nominal, so feet never
   * protrude. Composes with {@link feet}: the frame is laid out from the
   * overhang at the base (`overhangBaseSides`), not the rim, so feet stop where
   * the tapered wall does. A custom shape (`cellMask`) takes no taper.
   */
  readonly taper?: WallTaperConfig;
  /**
   * Lets the overhang grow a custom shape. Without it a custom shape prints at
   * its grid size: designs saved before custom shapes took an overhang can hold
   * one that never printed.
   */
  readonly customShape?: boolean;
}
