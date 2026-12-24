/** The stencil has 8 bits for each pixel, which everything in a 3D view shares. */

/** Where a cut counts the faces that it goes through. */
export const CUT_COUNT_BITS = 0x3f;
/** Each marks the pixels that have its tint, so that none gets the same tint twice. */
export const SELECTED_BIT = 0x40;
export const HOVERED_BIT = 0x80;
