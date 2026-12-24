import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useBaseplatePageStore } from '../store/baseplatePageStore';

function letGo(): void {
  const { setHoveredPart, setSelectedPart } = useBaseplatePageStore.getState();
  setHoveredPart(null);
  setSelectedPart(null);
}

/** A selected part belongs to the plate on screen, so leaving that plate lets go of it. */
export function useLetGoOfPart(): void {
  useEffect(() => {
    const stop = useLayoutStore.subscribe((now, before) => {
      // Saving a plate, or a copy of it, changes its id and keeps its settings.
      const isOtherPlate =
        now.layout.activeBaseplateId !== before.layout.activeBaseplateId &&
        now.layout.baseplateParams !== before.layout.baseplateParams;
      if (now.activeLayoutId !== before.activeLayoutId || isOtherPlate) letGo();
    });
    return () => {
      stop();
      letGo();
    };
  }, []);
}
