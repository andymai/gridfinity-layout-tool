import { useDesignerStore } from '@/features/bin-designer/store';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { usePointedSettings } from '@/shared/hooks/usePointedSettings';

/** What the mouse rests on in the panel lights up on the bin. */
export function useLightParts(): Partial<ReturnType<typeof usePointedSettings>> {
  const setPointedSettings = useDesignerStore((s) => s.setPointedSettings);
  const handlers = usePointedSettings(setPointedSettings);
  return useFeatureFlag('model_editing') ? handlers : {};
}
