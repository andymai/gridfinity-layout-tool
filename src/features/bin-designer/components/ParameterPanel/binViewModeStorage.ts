/** Persist the bin designer's panel view mode across sessions (best-effort). */

/** One section open at a time, all of them in one list, or a page for each. */
export type BinPanelViewMode = 'one' | 'scroll' | 'rail';

const VIEW_MODE_KEY = 'gridfinity-designer-view-mode-v1';

export function loadViewMode(): BinPanelViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_KEY);
    return saved === 'scroll' || saved === 'rail' ? saved : 'one';
  } catch {
    return 'one';
  }
}

export function saveViewMode(mode: BinPanelViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // best-effort
  }
}
