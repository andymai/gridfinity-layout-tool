import { useCallback } from 'react';
import { useMobileStore, useViewStore } from '@/core/store';
import { inspectorHidden } from '@/core/store/view';

/**
 * Shows the inspector where the current layout has it: the bottom sheet on a
 * phone, the right panel on every wider screen. The action returns false when
 * the inspector already shows, and leaves it open. The whole grid canvas calls
 * this hook, so it subscribes to no store.
 */
export function useOpenInspector(isMobile: boolean): () => boolean {
  return useCallback(() => {
    if (isMobile) {
      const { activeMobilePanel, setActiveMobilePanel } = useMobileStore.getState();
      setActiveMobilePanel('inspector');
      return activeMobilePanel !== 'inspector';
    }
    const view = useViewStore.getState();
    if (!inspectorHidden(view)) return false;
    view.showInspector();
    return true;
  }, [isMobile]);
}
