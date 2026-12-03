/**
 * Constants for the WebGL cutout renderer.
 */

/** Render order layers (higher = drawn later = on top) */
export const RENDER_ORDER = {
  BACKGROUND: 0,
  /**
   * The bin's interior, drawn under a LID board purely for alignment. Above the
   * background so it is not lost in it, below every shape so it stays scenery.
   */
  REFERENCE_OUTLINE: 0.5,
  /** Above the bin surface and its dot grid, below every cutout shape. */
  TAPER_BAND: 1,
  SHAPES: 10,
  GROUP_FILL: 11,
  GROUP_STROKE: 12,
  /** Over the shapes: a leaned or flared pocket's opening reaches past the drawn shape. */
  OPENING: 13,
  OFF_BOARD: 15,
  SMART_GUIDES: 20,
  /** A proposed change's ghost pockets: over every shape, under what the user is drawing. */
  GHOST_POCKET_FILL: 22,
  GHOST_POCKET_LINES: 23,
  DRAWING_PREVIEW: 25,
  GROUP_BOUNDS: 30,
  HANDLES: 40,
  ROTATION_HANDLE: 41,
  MARQUEE: 50,
} as const;

/**
 * Stacking (`Cutout.zIndex`) applied on top of a RENDER_ORDER band.
 *
 * Two separate channels, because the editor draws with `depthTest: false`:
 * scene Z decides which shape wins the click (raycast distance), `renderOrder`
 * decides which fill draws on top. Both have to move together or "bring to
 * front" would look right but click wrong, or vice versa.
 *
 * `Z_LAYER_STEP` exceeds the area tiebreaker's 0.01 ceiling so explicit
 * z-order always beats the smaller-shape heuristic, and `Z_LAYER_MAX` keeps
 * the stack under 50mm — well inside the camera (z=100, near 0.1). The
 * render-order offset stays below 1 so a shape in SHAPES (10) can never bleed
 * into GROUP_FILL (11).
 */
export const Z_LAYER_STEP = 0.05;
export const Z_LAYER_MAX = 900;
export const Z_LAYER_RENDER_STEP = 0.001;

/**
 * z-index range for drei `<Html>` overlays (dimension chips, drag tooltip,
 * lock badge, ruler readout). drei's default range starts at ~16.7 million,
 * which paints these chips through the cutout context menu (`z-50`) and its
 * `z-40` scrim — every in-canvas HTML overlay must stay below both.
 */
export const HTML_OVERLAY_Z_INDEX_RANGE: [number, number] = [30, 0];

/** Camera zoom limits (zoom = pixels per mm for the orthographic camera) */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 50;
export const ZOOM_STEP = 1.25;

/** Fraction of canvas to leave as padding around the bin when fitting to view */
export const FIT_PADDING = 0.08;

/** Colors — match app theme (amber accent on dark surface) */
export const ACCENT_COLOR_HEX = '#f59e0b'; // --color-accent
export const HANDLE_COLOR = '#fbbf24';
export const HANDLE_STROKE_COLOR = '#ffffff';
/** Off-board warning frame — red to stay distinct from the amber selection. */
export const OFF_BOARD_COLOR = '#ef4444'; // --color-error
/**
 * Pocket check frame: orange and drawn dashed, so it reads apart from both the
 * solid amber selection and the solid red off-board frame.
 */
export const ISSUE_COLOR = '#fb923c';

/** A split pocket's dividing line: distinct from the warning frames and the selection. */
export const SPLIT_COLOR = '#38bdf8';
/**
 * Taper band — slate rather than a warning colour. Nothing is wrong when it
 * shows; it marks where a deep cutout gets trimmed, and it must not compete
 * with the amber selection or the red off-board frame.
 */
export const TAPER_BAND_COLOR = '#94a3b8';
/**
 * Reference outline — the same slate as the taper band, at a lower opacity. It
 * marks where another PART is, not where this board ends, so it must read as
 * background rather than as anything enclosing the shapes.
 */
export const REFERENCE_OUTLINE_COLOR = '#94a3b8';
/** Mid slate, so the dashes read on a light or a dark bin colour. */
export const OPENING_COLOR = '#64748b';

/** Handle sizes in screen pixels */
export const CORNER_HANDLE_SIZE = 10;
export const EDGE_HANDLE_WIDTH = 8;
export const EDGE_HANDLE_HEIGHT = 4;

/** Hover scale factor for handles */
export const HANDLE_HOVER_SCALE = 1.3;

/** SDF stroke width in screen pixels */
export const STROKE_WIDTH_SELECTED_PX = 1.5;
export const STROKE_WIDTH_DEFAULT_PX = 0.75;
export const STROKE_WIDTH_HOVER_PX = 1;
export const STROKE_WIDTH_GROUPED_PX = 0.75;

/** Rotation handle offset in screen pixels above the shape */
export const ROTATION_HANDLE_OFFSET_PX = 15;
export const ROTATION_HANDLE_RADIUS_PX = 4;
