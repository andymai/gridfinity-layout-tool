import { useCallback } from 'react';
import { useMobileStore, useViewStore } from '@/core/store';
import type { ViewStore } from '@/core/store';

/** The right panel does not show: by the user's own setting, or for a dock in its place. */
export const rightPanelHidden = (
  state: Pick<ViewStore, 'rightPanelCollapsed' | 'rightPanelYielded' | 'rightPanelPeek'>
): boolean => (state.rightPanelYielded ? !state.rightPanelPeek : state.rightPanelCollapsed);

/**
 * Shows the inspector where the current layout has it: the bottom sheet on a
 * phone, the right panel on every wider screen. The action returns false when
 * the inspector already shows, and leaves it open. Each bin on the grid calls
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
    if (!rightPanelHidden(view)) return false;
    view.toggleRightPanel();
    return true;
  }, [isMobile]);
}
