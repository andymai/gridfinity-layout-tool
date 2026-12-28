import { useCallback, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { createVariantLookup } from '@/shared/analytics/posthog/variantLookup';
import { createLocalStorageFlagStore } from '@/shared/hooks/createLocalStorageFlagStore';
import { useCollabMode } from '@/shared/hooks/useCollabMode';

export type DrawerSizePromptVariant = 'control' | 'ask';
export type DrawerSizePromptArm = 'none' | 'pending' | DrawerSizePromptVariant;

export interface UseDrawerSizePromptReturn {
  arm: DrawerSizePromptArm;
  markPromptDone: () => void;
}

const lookup = createVariantLookup('drawer-size-first', 'ask');

const store = createLocalStorageFlagStore({
  promptDone: 'gridfinity-planner-size-prompt-done',
});

export const syncDrawerSizePromptFlags = store.sync;
export const _resetDrawerSizePromptFlagCache = lookup.reset;

export function useDrawerSizePrompt(newToPlanner: boolean): UseDrawerSizePromptReturn {
  const { hasBins, measured, sharedPreview } = useLayoutStore(
    useShallow((state) => ({
      hasBins: state.layout.bins.length > 0,
      measured: state.layout.drawer.measuredMm !== undefined,
      sharedPreview: state.activeLayoutId === SHARED_PREVIEW_ID,
    }))
  );
  const { isCollaborative } = useCollabMode();
  const { promptDone } = store.useFlags();
  const [variant, setVariant] = useState<DrawerSizePromptVariant | null>(null);

  const eligible =
    newToPlanner && !hasBins && !measured && !sharedPreview && !isCollaborative && !promptDone;

  useEffect(() => {
    if (!eligible || variant !== null) return;
    let active = true;
    void lookup.get().then((resolved) => {
      if (active) setVariant(resolved);
    });
    return () => {
      active = false;
    };
  }, [eligible, variant]);

  const markPromptDone = useCallback(() => {
    store.setFlag('promptDone');
  }, []);

  const arm: DrawerSizePromptArm = eligible ? (variant ?? 'pending') : 'none';
  return { arm, markPromptDone };
}
