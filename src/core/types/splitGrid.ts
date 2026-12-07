/**
 * What a linked design's registry entry records about cutting along grid
 * lines, so the layout cuts a placed bin where the export does without loading
 * the design. Present only on a design that cuts along grid lines.
 */
export interface DesignSplitGridFacts {
  /** Uniform half-unit feet: cuts may fall on every half line. */
  readonly halfSockets: boolean;
  /** Foot lattice per axis, already resolved for the design's size and mask. */
  readonly latticeX: 'grid' | 'half';
  readonly latticeY: 'grid' | 'half';
  /** A solid bin can take a piece cut on all four sides; a hollow one cannot. */
  readonly solid: boolean;
}
