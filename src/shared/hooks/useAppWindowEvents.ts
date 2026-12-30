import { useCallback, useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useLayoutStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { downloadLayoutAsFile } from '@/core/storage';
import { SHORTCUTS } from '@/core/constants';
import { isOk } from '@/core/result';
import { useTranslation } from '@/i18n';

export interface AppWindowEventsDeps {
  readonly setIsHelpOpen: Dispatch<SetStateAction<boolean>>;
  readonly openHelp: () => void;
  readonly setCommandPaletteOpen: (open: boolean) => void;
  readonly setCommandPaletteInitialQuery: (query: string) => void;
  readonly navigateToSupporters: () => void;
  readonly navigateToDesigner: () => void;
}

/**
 * App-level window-event listeners for cross-tree surfaces that dispatch instead
 * of holding a ref to the shell: the command palette (open pre-filled, jump to
 * /supporters or /designer), the Help modal/keyboard shortcut, and the download
 * trigger. Split out of App.tsx to keep the shell within its line budget.
 *
 * The `open-help-modal` event calls `openHelp`, which picks the help surface for
 * the page and width. The `?` and `/` keys toggle the Help modal through
 * `setIsHelpOpen` on every page. Returns nothing, and removes its listeners on unmount.
 */
export function useAppWindowEvents({
  setIsHelpOpen,
  openHelp,
  setCommandPaletteOpen,
  setCommandPaletteInitialQuery,
  navigateToSupporters,
  navigateToDesigner,
}: AppWindowEventsDeps): void {
  const t = useTranslation();
  // Allow external surfaces (e.g. HelpModal's empty-state fall-through) to open
  // the command palette pre-filled with a query via a window event.
  useEffect(() => {
    const handler = (e: CustomEvent<{ query?: string }>) => {
      setCommandPaletteInitialQuery(e.detail.query ?? '');
      setCommandPaletteOpen(true);
    };
    window.addEventListener('open-command-palette', handler as EventListener);
    return () => window.removeEventListener('open-command-palette', handler as EventListener);
  }, [setCommandPaletteOpen, setCommandPaletteInitialQuery]);

  useEffect(() => {
    const handler = () => navigateToSupporters();
    window.addEventListener('view-supporters', handler);
    return () => window.removeEventListener('view-supporters', handler);
  }, [navigateToSupporters]);

  const handleHelpKeyboard = useCallback(
    (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if ((SHORTCUTS.HELP as readonly string[]).includes(e.key)) {
        e.preventDefault();
        setIsHelpOpen((prev) => !prev);
      }
    },
    [setIsHelpOpen]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleHelpKeyboard);
    return () => window.removeEventListener('keydown', handleHelpKeyboard);
  }, [handleHelpKeyboard]);

  useEffect(() => {
    window.addEventListener('open-help-modal', openHelp);
    return () => window.removeEventListener('open-help-modal', openHelp);
  }, [openHelp]);

  useEffect(() => {
    const handleSwitchToDesigner = () => navigateToDesigner();
    window.addEventListener('switch-to-designer', handleSwitchToDesigner);
    return () => window.removeEventListener('switch-to-designer', handleSwitchToDesigner);
  }, [navigateToDesigner]);

  useEffect(() => {
    const handleDownloadLayout = () => {
      const layout = useLayoutStore.getState().layout;
      const filename = `${layout.name.replace(/[^a-z0-9]/gi, '-').toLowerCase()}.json`;
      void downloadLayoutAsFile(layout, filename).then((downloaded) => {
        if (!isOk(downloaded) && downloaded.error.code === 'STORAGE_MESH_MISSING')
          useToastStore.getState().addToast(t('toast.meshFileMissing'), 'error');
      });
    };
    window.addEventListener('download-layout', handleDownloadLayout);
    return () => window.removeEventListener('download-layout', handleDownloadLayout);
  }, [t]);
}
