import type {
  BinCellMask,
  DesignId,
  DesignSlantFacts,
  FractionalEdge,
  WallTaperSides,
} from '@/core/types';
import type { ItemKind } from '@/shared/types/item';

export interface LinkedSlantFacts extends DesignSlantFacts {
  /** The design's own size, which a turned or not yet resynced placement can differ from. */
  readonly width?: number;
  readonly depth?: number;
  /** For a parametric bin only: Ask AI links no bin to a design without it. */
  readonly height?: number;
  /** The height of any other kind. */
  readonly itemHeight?: number;
  /** The base has no socket, so the lean starts at the bed. */
  readonly flatBase?: boolean;
  readonly fractionalEdgeX?: FractionalEdge;
  readonly fractionalEdgeY?: FractionalEdge;
  /** The design's custom shape, absent for a rectangle. */
  readonly cellMask?: BinCellMask;
  /** How far the design prints past its footprint, in its own frame; absent when it does not. */
  readonly overhangMm?: WallTaperSides;
  /** Absent for a parametric bin, as in the registry. */
  readonly kind?: ItemKind;
}

/**
 * Registered from the shell, because the facts live in the bin-designer
 * registry. Undefined for a design the registry does not know, whose placed
 * slant then applies on its own.
 */
export type LinkedSlantResolver = (designId: DesignId) => LinkedSlantFacts | undefined;

let linkedSlantResolver: LinkedSlantResolver | null = null;

export function registerLinkedSlantResolver(resolver: LinkedSlantResolver | null): void {
  linkedSlantResolver = resolver;
}

export function hasLinkedDesignFacts(): boolean {
  return linkedSlantResolver !== null;
}

/** A design's facts from the registry, or undefined where the registry does not know it. */
export function linkedDesignFacts(designId: DesignId): LinkedSlantFacts | undefined {
  return linkedSlantResolver?.(designId);
}

/**
 * The shape that a bin linked to the design takes: the design's mask, null for
 * a rectangle, or undefined where the registry does not know the design, so a
 * bin keeps the shape that it has.
 */
export function linkedCellMask(designId: DesignId): BinCellMask | null | undefined {
  const facts = linkedSlantResolver?.(designId);
  if (facts === undefined) return undefined;
  return facts.cellMask ?? null;
}

/** Runs `fn` as though one design's facts were `next` of them, to check a change before making it. */
export function withLinkedSlantFacts<T>(
  designId: DesignId,
  next: (facts: LinkedSlantFacts | undefined) => LinkedSlantFacts | undefined,
  fn: () => T
): T {
  const resolver = linkedSlantResolver;
  linkedSlantResolver = (id) => (id === designId ? next(resolver?.(id)) : resolver?.(id));
  try {
    return fn();
  } finally {
    linkedSlantResolver = resolver;
  }
}
