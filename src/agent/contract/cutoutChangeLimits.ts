/** The cutout editor's own limits, which a test pins to its constants. */
export const CUTOUT_CHANGE_LIMITS = {
  CHANGES: 40,
  /** The farthest a pocket may sit from the floor's lower-left corner, in mm; the floor limits it further. */
  POSITION_MM: 1000,
  /** The smallest and the largest pocket size, in mm. */
  SIZE_MIN_MM: 2,
  SIZE_MM: 1000,
  /** The shallowest and the deepest pocket, in mm; the fill depth limits it further. */
  DEPTH_MIN_MM: 0.5,
  DEPTH_MM: 500,
  LABEL: 50,
  POLYGON_SIDES: { min: 3, max: 12 },
  /** The most points of one ring of a drawn pocket, and the most islands in it. */
  PATH_POINTS: 200,
  PATH_HOLES: 64,
  /** The longest SVG path data of a drawn pocket, in characters. */
  PATH_DATA: 8000,
  /** How far a trapezoid's narrow end may narrow, as a fraction of its width, either way. */
  TAPER: 0.95,
  CLEARANCE_MM: 5,
  CHAMFER_MM: 5,
  LEAN_DEG: 80,
  FLOOR_MM: 350,
  OPEN_SIDE_MIN_MM: 1,
  REPEAT_COUNT: 50,
  REPEAT_LABELS: 400,
  REPEAT_PITCH_MM: { min: 1, max: 200 },
  /** The most sizes of a new tool set. A set of batteries, which it does not take, holds more. */
  TOOL_SET_SIZES: 30,
  /** The smallest engraved size of a tool set, the type controls' fixed size floor; 0 leaves it off. */
  TOOL_SET_LABEL_MIN_MM: 2,
  /** The widest gap that Auto-arrange's control takes, in mm. */
  ARRANGE_GAP_MAX_MM: 20,
  /**
   * The bin sizes that the designer takes, in grid units, in half-unit steps.
   * The design rules' check also holds width × depth to the designer's footprint cap.
   */
  BIN_UNITS: { min: 0.5, max: 50 },
  /** Less plastic than this between two cuts, or in a wall, prints weak; the pocket checks' floor. */
  WALL_MIN_MM: 1.2,
  /** The thinnest floor under a pocket that the pocket checks pass, and that their fix leaves. */
  FLOOR_MIN_MM: 1.2,
  /** The widest Simplify and Round inside corners of the Outline cleanup, and their steps, in mm. */
  SMOOTH_SIMPLIFY_MAX_MM: 2,
  SMOOTH_ROUND_MAX_MM: 5,
  SMOOTH_SIMPLIFY_STEP_MM: 0.05,
  SMOOTH_ROUND_STEP_MM: 0.5,
  /**
   * The most cleanups in one call, and what they may cost in all, as the pockets
   * stood: the mm of their rings as cut, and SMOOTH_POINT_COST for each point.
   * Each cleanup runs on the reader's main thread. The rule bounds its work for
   * each unit of this cost, so the time of one call follows the two.
   */
  SMOOTHS: 8,
  SMOOTH_COST: 1000,
  SMOOTH_POINT_COST: 0.01,
} as const;
