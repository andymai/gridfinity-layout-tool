import type { BinParams, WallSide } from '@/features/bin-designer/types';

/** Mark every visible "Scan a tool" and "Add a tool set" entry in the panel. */
export const SCAN_TOOL_TARGET = 'bd-scan-tool';
export const TOOL_SET_TARGET = 'bd-tool-set';
/** Marks the exact sizes fold, which only fixed dividers have. */
export const EXACT_SIZES_TARGET = 'bd-exact-sizes';
export const COMPARTMENTS_TARGET = 'bd-compartments';
/** Marks the switch in the base section. */
export const DETACHABLE_FEET_TARGET = 'bd-detachable-feet';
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

/** A setting that the open design cannot use now. */
export interface OffSetting {
  readonly reason: string;
  /** The control to change first, where the setting itself does not show. */
  readonly at?: string;
}
type OffReader = () => (id: string) => OffSetting | null;

let shown: ControlAvailabilityContext | null = null;
let readOff: OffReader | null = null;

/** Which settings are off in the panel that shows, by their search id. No panel knows of none. */
export function shownOffSettings(): (id: string) => OffSetting | null {
  return readOff?.() ?? (() => null);
}

export function showOffSettings(reader: OffReader): () => void {
  readOff = reader;
  return () => {
    if (readOff === reader) readOff = null;
  };
}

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

/**
 * Whether a sub-option is mounted, beyond its section being shown. In print fit
 * the bed and nozzle rows always render; an option without a marker of its own
 * is one of the split controls.
 */
export function isDesignerOptionAvailable(
  option: { readonly section: string; readonly target?: string },
  ctx: ControlAvailabilityContext
): boolean {
  if (option.section === 'bd-print-fit' && option.target === undefined) {
    return ctx.splitOptionsShown;
  }
  return isDesignerControlAvailable(option.section, ctx);
}
