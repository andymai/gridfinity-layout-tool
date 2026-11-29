import { create } from 'zustand';
import type { LayoutId } from '@/core/types';

interface LayoutConflictState {
  /** The open layout, while another tab's save of it waits on unsaved edits here. */
  layoutId: LayoutId | null;
}

interface LayoutConflictActions {
  raise: (layoutId: LayoutId) => void;
  clear: () => void;
}

export type LayoutConflictStore = LayoutConflictState & LayoutConflictActions;

export const INITIAL_LAYOUT_CONFLICT_STATE: LayoutConflictState = {
  layoutId: null,
};

export const useLayoutConflictStore = create<LayoutConflictStore>((set) => ({
  ...INITIAL_LAYOUT_CONFLICT_STATE,
  raise: (layoutId) => {
    set({ layoutId });
  },
  clear: () => {
    set({ layoutId: null });
  },
}));
