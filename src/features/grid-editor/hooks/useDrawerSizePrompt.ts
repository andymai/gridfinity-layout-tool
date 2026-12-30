import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { createLocalStorageFlagStore } from '@/shared/hooks/createLocalStorageFlagStore';
import { useCollabMode } from '@/shared/hooks/useCollabMode';

export interface UseDrawerSizePromptReturn {
  /** The empty grid asks for the drawer size in place of the draw hint. */
  asksForSize: boolean;
  markPromptDone: () => void;
}

const store = createLocalStorageFlagStore({
  promptDone: 'gridfinity-planner-size-prompt-done',
});

export const syncDrawerSizePromptFlags = store.sync;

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

  const asksForSize =
    newToPlanner && !hasBins && !measured && !sharedPreview && !isCollaborative && !promptDone;

  const markPromptDone = useCallback(() => {
    store.setFlag('promptDone');
  }, []);

  return { asksForSize, markPromptDone };
}
