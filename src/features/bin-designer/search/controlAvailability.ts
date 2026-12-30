import type { BinParams, WallSide } from '@/features/bin-designer/types';

/** Mark every visible "Scan a tool" and "Add a tool set" entry in the panel. */
export const SCAN_TOOL_TARGET = 'bd-scan-tool';
export const TOOL_SET_TARGET = 'bd-tool-set';
/** Marks the exact sizes fold, which only fixed dividers have. */
export const EXACT_SIZES_TARGET = 'bd-exact-sizes';
export const COMPARTMENTS_TARGET = 'bd-compartments';
/** Each marks the row of one switch in its section. */
export const DETACHABLE_FEET_TARGET = 'bd-detachable-feet';
export const MAGNET_HOLES_TARGET = 'bd-magnet-holes';
export const SCREW_HOLES_TARGET = 'bd-screw-holes';
export const STACKING_LIP_TARGET = 'bd-stacking-lip';
export const HALF_GRID_TARGET = 'bd-half-grid';
export const WALL_CONNECTORS_TARGET = 'bd-wall-connectors';
export type SizeAxis = 'columns' | 'rows';
/** The sizes of one wall's cutout, or of all of them while they are linked. */
export const wallCutoutTarget = (side: WallSide | 'linked'): string => `bd-wall-cutout-${side}`;

/** A cutout in the list that stands in for the editor on a small screen. */
export const cutoutTarget = (id: string): string => `bd-cutout-${id}`;

/** Marks one size in there, counted from the left or the front. */
export const exactSizeTarget = (axis: SizeAxis, index: number): string =>
  `${EXACT_SIZES_TARGET}-${axis}-${index}`;
/** Markers inside Dimensions (the units fold) and Print fit (the bed and nozzle rows). */
export const UNITS_TARGET = 'bd-units';
export const PRINT_BED_TARGET = 'bd-print-bed';
export const NOZZLE_TARGET = 'bd-nozzle';

/**
 * The panel state a control's availability depends on. A control whose section
 * is not currently mounted is left out of results so a jump never dead-ends on
 * the dispatcher's silent 2s timeout.
 */
export interface ControlAvailabilityContext {
  readonly style: BinParams['style'];
  readonly hasText: boolean;
  /**
   * The print-fit section renders its split controls. A bin that fits, fits
   * diagonally, or leans too far shows the section without them.
   */
  readonly splitOptionsShown: boolean;
  /** The `sliding_tray` labs flag — the slide-tray section only mounts when on. */
  readonly slideTrayEnabled: boolean;
  /** The bin has a lid: the Text group mounts lid text only then. */
  readonly lidEnabled: boolean;
  /** A bin that can take cutouts: when a "Scan a tool" entry renders. */
  readonly scanAvailable: boolean;
  /** {@link scanAvailable} on desktop: when an "Add a tool set" entry renders. */
  readonly toolSetAvailable: boolean;
}

let shown: ControlAvailabilityContext | null = null;

/**
 * The search bar's context, for code outside the panel that sends the reader
 * to a control, such as a label in an Ask AI answer. Null while no panel shows.
 */
export function shownAvailability(): ControlAvailabilityContext | null {
  return shown;
}

/** Returns the cleanup, which clears only this context, so a later panel's stays. */
export function showAvailability(ctx: ControlAvailabilityContext): () => void {
  shown = ctx;
  return () => {
    if (shown === ctx) shown = null;
  };
}

/**
 * The conditionally-mounted controls; everything else has an always-mounted
 * marker. Label tabs need a standard style; typography needs text on the bin;
 * lid text needs a lid; the slide tray is behind a labs flag.
 */
export function isDesignerControlAvailable(
  controlId: string,
  ctx: ControlAvailabilityContext
): boolean {
  switch (controlId) {
    case 'bd-label-tabs':
    case EXACT_SIZES_TARGET:
      return ctx.style === 'standard';
    case 'bd-type':
      return ctx.hasText;
    case 'bd-slide-tray':
      return ctx.slideTrayEnabled;
    case 'bd-lid-text':
      return ctx.lidEnabled;
    case SCAN_TOOL_TARGET:
      return ctx.scanAvailable;
    case TOOL_SET_TARGET:
      return ctx.toolSetAvailable;
    default:
      return true;
  }
}

/** The rows of print fit that also show for a bin in one piece. */
const ALWAYS_IN_PRINT_FIT: ReadonlySet<string | undefined> = new Set([
  PRINT_BED_TARGET,
  NOZZLE_TARGET,
]);

/** Whether a sub-option is mounted, beyond its section being shown. */
export function isDesignerOptionAvailable(
  option: { readonly section: string; readonly target?: string },
  ctx: ControlAvailabilityContext
): boolean {
  if (option.section === 'bd-print-fit' && !ALWAYS_IN_PRINT_FIT.has(option.target)) {
    return ctx.splitOptionsShown;
  }
  return isDesignerControlAvailable(option.section, ctx);
}
