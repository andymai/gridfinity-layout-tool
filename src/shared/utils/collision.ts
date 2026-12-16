import type { Bin } from '@/core/types';
import { hashMask } from './cellMask';
import { footprintRects, type Footprint, type FootprintRect } from './binShape';

/**
 * Reverse layers for display purposes.
 * Layers are stored bottom-to-top but displayed top-to-bottom in the UI.
 */
export function getDisplayLayers<T>(layers: T[]): T[] {
  return [...layers].reverse();
}

/**
 * Resolves how far a bin's linked design stands above its nominal `height`,
 * in height units (see `linkedStackExcessUnits`). Registered from the shell
 * composition root because the data lives in the bin-designer registry, which
 * this module must not import. Unregistered (or a bin without a link) means
 * zero excess.
 */
export type LinkedExcessResolver = (bin: Bin) => number;

let linkedExcessResolver: LinkedExcessResolver | null = null;
let linkedExcessVersion: () => unknown = () => 0;
let registrations = 0;
const excessListeners = new Set<() => void>();

export function registerLinkedExcessResolver(
  resolver: LinkedExcessResolver | null,
  version?: () => unknown
): void {
  linkedExcessResolver = resolver;
  linkedExcessVersion = version ?? ((): unknown => 0);
  registrations += 1;
  notifyLinkedExcessChanged();
}

/** For the registrant: a design's rise may have changed outside the layout store. */
export function notifyLinkedExcessChanged(): void {
  for (const listener of excessListeners) listener();
}

export function subscribeLinkedExcess(listener: () => void): () => void {
  excessListeners.add(listener);
  return () => {
    excessListeners.delete(listener);
  };
}

/** Changes whenever the linked excess of an unchanged bin could have changed. */
export function linkedExcessCacheKey(): string {
  return `${registrations}:${String(linkedExcessVersion())}`;
}

export function linkedExcessUnits(bin: Bin): number {
  if (bin.linkedDesignId === undefined || linkedExcessResolver === null) return 0;
  const excess = linkedExcessResolver(bin);
  // The resolver is pluggable, so its output is not trusted: a NaN here would
  // flow into every stack height above the bin and make each drawer and
  // clearance comparison false, silently disabling both limits.
  return Number.isFinite(excess) && excess > 0 ? excess : 0;
}

function rectsOverlap(a: FootprintRect, b: FootprintRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.depth && b.y < a.y + a.depth;
}

/** Whether two footprints cover exactly the same area. */
export function sameFootprint(a: Footprint, b: Footprint): boolean {
  const sizes = a.x === b.x && a.y === b.y && a.width === b.width && a.depth === b.depth;
  const shape = ({ cellMask }: Footprint) => (cellMask ? hashMask(cellMask) : undefined);
  return sizes && shape(a) === shape(b);
}

/**
 * Whether two footprints share any area. A bin with a custom shape covers only
 * its own cells, so another footprint can stand in the cells it leaves empty.
 */
export function footprintsOverlap(a: Footprint, b: Footprint): boolean {
  if (!rectsOverlap(a, b)) return false;
  if (a.cellMask === undefined && b.cellMask === undefined) return true;
  const bRects = footprintRects(b);
  return footprintRects(a).some((r) => bRects.some((s) => rectsOverlap(r, s)));
}
