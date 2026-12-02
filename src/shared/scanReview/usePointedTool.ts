import { useState } from 'react';
import type { Point, SceneShape } from '@/shared/scanTrace';

/**
 * The listed tool the reader points at, held by its traced outline rather than
 * its place in the list. A removal, a new scale or the other side's trace moves
 * the places; a tool that is gone, as after a new search, points at nothing.
 * A new scale keeps each outline, so the same tool stays pointed.
 */
export function usePointedTool(shapes: readonly SceneShape[]): {
  readonly pointed: number | null;
  readonly onPoint: (index: number | null) => void;
} {
  const [outline, setOutline] = useState<readonly Point[] | null>(null);
  const index = outline ? shapes.findIndex((shape) => shape.imagePoints === outline) : -1;
  return {
    pointed: index === -1 ? null : index,
    onPoint: (at) => setOutline(at === null ? null : (shapes.at(at)?.imagePoints ?? null)),
  };
}
