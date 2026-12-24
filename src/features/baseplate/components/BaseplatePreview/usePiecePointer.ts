import { useEffect, useMemo, useRef } from 'react';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';

const CLICK_TRAVEL_PX = 4;

interface PointerHit {
  readonly stopPropagation: () => void;
}

interface ClickHit extends PointerHit {
  readonly shiftKey: boolean;
  /** How far the pointer went between down and up, in pixels. */
  readonly delta: number;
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
        if (e.shiftKey || e.delta > CLICK_TRAVEL_PX) return;
        store().setSelectedPieceLabel(store().selectedPieceLabel === label ? null : label);
      },
    };
  }, [label]);
  const { onPointerOut } = pointer;
  useEffect(() => (pickable ? onPointerOut : undefined), [onPointerOut, pickable]);
  return pickable ? pointer : null;
}
