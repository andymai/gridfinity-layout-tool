import type { Layout, StoredBaseplateParams, LayoutId, BaseplateDesignId } from '@/core/types';

/** Source of the last edit to the layout - used to distinguish local edits from remote imports */
export type EditSource = 'local' | 'remote' | 'init' | null;

export interface LayoutState {
  layout: Layout;
  activeLayoutId: LayoutId | null; // ID of the layout in the library (null for unsaved)
  lastEditSource: EditSource; // Tracks whether last change was local, remote, or initial load
  /** Counts the plates that a load put in the layout: stored as local edits, but not made by the person. */
  plateLoads: number;

  importLayout: (layout: Layout, layoutId?: LayoutId, source?: EditSource) => void;

  setActiveLayoutId: (id: LayoutId | null) => void;

  setBaseplateParams: (params: StoredBaseplateParams) => void;
  /**
   * Non-undoable direct set of the active baseplate pointer + materialized
   * params. Used by load-time auto-resolution (seed/re-materialize/orphan) so
   * it never pollutes undo history; user-initiated switches go through the
   * CQRS `layout.setActiveBaseplate` command instead.
   */
  setActiveBaseplateLocal: (
    designId: BaseplateDesignId | null,
    params: StoredBaseplateParams
  ) => void;

  // History restoration (used by history store for undo/redo)
  restoreLayout: (layout: Layout) => void;
}

/** Zustand immer `set` function — receives a mutator that operates on the mutable draft */
export type ImmerSet = (fn: (state: LayoutState) => void) => void;
/** Wrapper around `set` that also marks the edit source as 'local' */
export type SetLocal = (fn: (state: LayoutState) => void) => void;
