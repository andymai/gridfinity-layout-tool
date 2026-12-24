import { createContext, useContext, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { HIGHLIGHT, highlightFor } from './highlight';

export const STROKE_SELECTED = HIGHLIGHT.accent;

export interface ShapeColors {
  readonly cutFillColor: THREE.Color;
  /** Fill brightness at the outline and at the centre: a pocket darkens to its wall. */
  readonly shade: THREE.Vector2;
  readonly strokeDefault: THREE.Color;
  readonly strokeGrouped: THREE.Color;
  readonly strokeHover: THREE.Color;
  readonly strokeSelected: THREE.Color;
}

/** Whether shapes on the board are pockets, drawn darker than the bin, or raised, drawn lighter. */
export const ShapeToneContext = createContext<'cut' | 'raised'>('cut');

const WHITE = new THREE.Color(1, 1, 1);

export function useShapeColors(binColor: string): ShapeColors {
  const tone = useContext(ShapeToneContext);
  return useMemo(() => {
    const base = new THREE.Color(binColor);
    return {
      cutFillColor:
        tone === 'raised' ? base.clone().lerp(WHITE, 0.7) : base.clone().multiplyScalar(0.7),
      shade: tone === 'raised' ? new THREE.Vector2(0.82, 1) : new THREE.Vector2(0.55, 0.9),
      strokeDefault: base.clone().multiplyScalar(0.5),
      strokeGrouped: base.clone().multiplyScalar(0.35),
      strokeHover: base.clone().multiplyScalar(0.4),
      strokeSelected: highlightFor(binColor).accent,
    };
  }, [binColor, tone]);
}

interface StrokeState {
  readonly isSelected: boolean;
  readonly isHovered: boolean;
  readonly isGrouped: boolean;
}

export function pickStrokeColor(
  { isSelected, isHovered, isGrouped }: StrokeState,
  colors: ShapeColors
): THREE.Color {
  if (isSelected) return colors.strokeSelected;
  if (isHovered) return colors.strokeHover;
  if (isGrouped) return colors.strokeGrouped;
  return colors.strokeDefault;
}

interface ShapePointerOptions {
  readonly cutoutId: string;
  readonly isSelected: boolean;
  readonly disablePointerEvents?: boolean;
  readonly onSelect: (id: string, additive: boolean) => void;
  readonly onDragStart?: (id: string, mmX: number, mmY: number, altKey?: boolean) => void;
  readonly onDoubleClick?: (id: string) => void;
}

export function useShapePointerHandlers({
  cutoutId,
  isSelected,
  disablePointerEvents,
  onSelect,
  onDragStart,
  onDoubleClick,
}: ShapePointerOptions) {
  const [isHovered, setIsHovered] = useState(false);

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.button !== 0) return;
    // Let the click fall through to the background while a tool owns picks.
    if (disablePointerEvents) return;
    e.stopPropagation();
    const additive = e.nativeEvent.shiftKey;
    onSelect(cutoutId, additive);
    if (onDragStart && !additive) {
      onDragStart(cutoutId, e.point.x, e.point.y, e.nativeEvent.altKey);
    }
  };

  const handleDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    if (disablePointerEvents) return;
    e.stopPropagation();
    onDoubleClick?.(cutoutId);
  };

  const handlePointerEnter = () => {
    if (!isSelected) setIsHovered(true);
  };

  const handlePointerLeave = () => setIsHovered(false);

  return {
    isHovered,
    handlePointerDown,
    handleDoubleClick,
    handlePointerEnter,
    handlePointerLeave,
  };
}
