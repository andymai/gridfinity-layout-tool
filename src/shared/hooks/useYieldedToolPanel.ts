import { useShallow } from 'zustand/react/shallow';
import { useViewStore } from '@/core/store/view';
import type { SidePanelYield } from '@/design-system';

/** A tool's left panel while a dock, such as Ask AI's, needs its room; undefined otherwise. */
export function useYieldedToolPanel(): SidePanelYield | undefined {
  const { yielded, shown, onToggle } = useViewStore(
    useShallow((state) => ({
      yielded: state.leftPanelYielded,
      shown: state.leftPanelPeek,
      onToggle: state.toggleLeftPanel,
    }))
  );
  return yielded ? { shown, onToggle } : undefined;
}
