import type { BinParams } from '@/features/bin-designer/types';

/** Mark every visible "Scan a tool" and "Add a tool set" entry in the panel. */
export const SCAN_TOOL_TARGET = 'bd-scan-tool';
export const TOOL_SET_TARGET = 'bd-tool-set';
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
