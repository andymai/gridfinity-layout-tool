import { useCallback, useEffect, useMemo } from 'react';
import { isErr } from '@/core/result';
import { useTranslation } from '@/i18n';
import { showErrorToast } from '@/shared/hooks/useResultToast';
import { blockedByDesignPreview } from '../store/designPreview';
import { useDesignerStore } from '../store/designer';
import type { SettingsSyncOpened } from '../types/uiState';
import { saveFirstDesign } from '../utils/saveFirstDesign';

type Way = SettingsSyncOpened['way'];

export interface CopySettings {
  readonly toOthers: (way: Way) => void;
  readonly fromAnother: (way: Way) => Promise<void>;
}

/** A second click while the first save runs would save the bin twice. */
let firstSaveRuns = false;

export function useCopySettings(): CopySettings {
  const t = useTranslation();

  const toOthers = useCallback((way: Way): void => {
    useDesignerStore.getState().setSettingsSyncTargets([], { way, direction: 'to' });
  }, []);

  const fromAnother = useCallback(
    async (way: Way): Promise<void> => {
      if (firstSaveRuns) return;
      const { itemKind, currentDesignId, designName, setSettingsSyncTargets } =
        useDesignerStore.getState();
      const opened = { way, direction: 'from' } as const;
      if (itemKind !== 'bin') {
        setSettingsSyncTargets([], opened);
        return;
      }
      if (currentDesignId !== null) {
        setSettingsSyncTargets([currentDesignId], opened);
        return;
      }
      // A copy only writes to saved designs, and the first save captures the live
      // scene, which a preview covers.
      if (blockedByDesignPreview()) return;
      firstSaveRuns = true;
      try {
        const saved = await saveFirstDesign(designName, t);
        if (isErr(saved)) {
          showErrorToast(saved.error);
          return;
        }
        // Another design can open while this one saves.
        if (useDesignerStore.getState().currentDesignId !== saved.value.id) return;
        setSettingsSyncTargets([saved.value.id], opened);
      } finally {
        firstSaveRuns = false;
      }
    },
    [t]
  );

  return useMemo(() => ({ toOthers, fromAnother }), [toOthers, fromAnother]);
}

const TO_EVENT = 'bin-designer:copy-settings-to';
const FROM_EVENT = 'bin-designer:copy-settings-from';

/** The command palette can't import this feature, so its commands arrive as window events. */
export function useCopySettingsCommandBridge(): void {
  const { toOthers, fromAnother } = useCopySettings();
  useEffect(() => {
    const onTo = (): void => toOthers('command_palette');
    const onFrom = (): void => void fromAnother('command_palette');
    window.addEventListener(TO_EVENT, onTo);
    window.addEventListener(FROM_EVENT, onFrom);
    return () => {
      window.removeEventListener(TO_EVENT, onTo);
      window.removeEventListener(FROM_EVENT, onFrom);
    };
  }, [toOthers, fromAnother]);
}
