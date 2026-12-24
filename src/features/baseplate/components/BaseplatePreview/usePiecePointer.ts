import { useEffect, useMemo } from 'react';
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
  const pointer = useMemo((): PiecePointer => {
    const store = useBaseplatePageStore.getState;
    return {
      onPointerOver: (e) => {
        e.stopPropagation();
        store().setHoveredPieceLabel(label);
        document.body.style.cursor = 'pointer';
      },
      onPointerOut: () => {
        if (store().hoveredPieceLabel !== label) return;
        store().setHoveredPieceLabel(null);
        document.body.style.cursor = 'auto';
      },
      onClick: (e) => {
        e.stopPropagation();
        store().setSelectedPieceLabel(store().selectedPieceLabel === label ? null : label);
      },
    };
  }, [label]);
  useEffect(
    () => () => {
      if (useBaseplatePageStore.getState().hoveredPieceLabel === label) {
        document.body.style.cursor = 'auto';
      }
    },
    [label]
  );
  return pointer;
}
