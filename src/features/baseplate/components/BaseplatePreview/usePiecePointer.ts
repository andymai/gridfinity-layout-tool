import { useEffect, useMemo, useRef } from 'react';
import { isDrag } from '@/shared/components/preview/pointerTravel';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';

interface PointerHit {
  readonly stopPropagation: () => void;
}

interface ClickHit extends PointerHit {
  readonly shiftKey: boolean;
  /** How far the pointer went between down and up, in pixels. */
  readonly delta: number;
  readonly nativeEvent: object;
}

export interface PiecePointer {
  readonly onPointerOver: (e: PointerHit) => void;
  readonly onPointerOut: () => void;
  readonly onClick: (e: ClickHit) => void;
}

/**
 * Hover and selection of a split piece. A slanted ray goes through several of them.
 * Null while something else, like measuring, takes the pointer.
 */
export function usePiecePointer(label: string, pickable: boolean): PiecePointer | null {
  const overRef = useRef(false);
  const pointer = useMemo((): PiecePointer => {
    const store = useBaseplatePageStore.getState;
    return {
      onPointerOver: (e) => {
        e.stopPropagation();
        overRef.current = true;
        store().setHoveredPieceLabel(label);
        document.body.style.cursor = 'pointer';
      },
      onPointerOut: () => {
        if (!overRef.current) return;
        overRef.current = false;
        // The piece in front is entered before the one behind it is left.
        const hovered = store().hoveredPieceLabel;
        if (hovered !== null && hovered !== label) return;
        store().setHoveredPieceLabel(null);
        document.body.style.cursor = 'auto';
      },
      onClick: (e) => {
        e.stopPropagation();
        // The end of an orbit, or of a shift-drag that measured.
        const { nativeEvent } = e;
        const touch = 'pointerType' in nativeEvent && nativeEvent.pointerType === 'touch';
        if (e.shiftKey || isDrag(e.delta, touch)) return;
        store().setSelectedPieceLabel(store().selectedPieceLabel === label ? null : label);
      },
    };
  }, [label]);
  const { onPointerOut } = pointer;
  useEffect(() => (pickable ? onPointerOut : undefined), [onPointerOut, pickable]);
  return pickable ? pointer : null;
}
