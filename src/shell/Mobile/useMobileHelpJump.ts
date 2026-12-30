import { useEffect } from 'react';
import { useMobileStore, type MobilePanel } from '@/core/store/mobile';
import { helpJumpEventName } from '@/shared/help/helpJumpDispatcher';
import { useHelpJumpReady } from '@/shared/help/useHelpJumpReady';

const PANEL_OF_SURFACE: Readonly<Record<string, NonNullable<MobilePanel>>> = {
  'sidebar:grid-size': 'settings',
  'sidebar:physical-units': 'settings',
  'sidebar:layers': 'layers',
  'sidebar:categories': 'categories',
};

export function useMobileHelpJump(): void {
  useEffect(() => {
    const stops = Object.entries(PANEL_OF_SURFACE).map(([surface, panel]) => {
      const name = helpJumpEventName(surface);
      const openPanel = (): void => {
        const { setMobileLayersTab, setActiveMobilePanel } = useMobileStore.getState();
        if (panel === 'layers') setMobileLayersTab('layers');
        setActiveMobilePanel(panel);
      };
      window.addEventListener(name, openPanel);
      return () => window.removeEventListener(name, openPanel);
    });
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
  useHelpJumpReady('layout');
}
