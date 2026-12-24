import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '../store/baseplatePageStore';

const letGo = (): void => {
  const { setHoveredPart, setSelectedPart } = useBaseplatePageStore.getState();
  setHoveredPart(null);
  setSelectedPart(null);
};

/** A selected part belongs to the plate on screen, so leaving that plate lets go of it. */
export function useLetGoOfPart(): void {
  const layoutId = useLayoutStore((s) => s.activeLayoutId);
  const plateId = useLayoutStore((s) => s.layout.activeBaseplateId);
  useEffect(() => letGo, [layoutId]);
  useEffect(() => {
    // Saving gives a plate its first id, and it stays the same plate.
    return plateId ? letGo : undefined;
  }, [plateId]);
}
