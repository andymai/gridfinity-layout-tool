import { useEffect, useMemo, useRef } from 'react';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';

interface PointerHit {
  readonly stopPropagation: () => void;
}

export interface PiecePointer {
  readonly onPointerOver: (e: PointerHit) => void;
  readonly onPointerOut: () => void;
  readonly onClick: (e: PointerHit) => void;
}

/** Hover and selection of a split piece. A slanted ray goes through several of them. */
export function usePiecePointer(label: string): PiecePointer {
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
        store().setSelectedPieceLabel(store().selectedPieceLabel === label ? null : label);
      },
    };
  }, [label]);
  const { onPointerOut } = pointer;
  useEffect(() => onPointerOut, [onPointerOut]);
  return pointer;
}
