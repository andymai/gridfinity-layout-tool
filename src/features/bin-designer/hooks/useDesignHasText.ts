import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { useDesignerStore } from '@/features/bin-designer/store';
import { designHasText } from '@/features/bin-designer/utils/binText';

/** Whether the open design carries text that Typography styles. */
export function useDesignHasText(): boolean {
  const designId = useDesignerStore((s) => s.currentDesignId);
  const linkedBinLabels = useLayoutStore(
    useShallow((s) =>
      designId === null
        ? []
        : s.layout.bins.filter((b) => b.linkedDesignId === designId).map((b) => b.label)
    )
  );
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  return useDesignerStore((s) => designHasText(s.params, linkedBinLabels, nozzleSizeMm));
}
