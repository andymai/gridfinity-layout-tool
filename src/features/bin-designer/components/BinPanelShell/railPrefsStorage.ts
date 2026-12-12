/** Persist the last active designer rail page across sessions (best-effort). */

import type { DesignerCategory } from '@/features/bin-designer/types';
import type { PanelGroup } from '@/features/bin-designer/components/ParameterPanel/groupModified';

const CATEGORY_KEY = 'gridfinity-designer-category-v1';

/**
 * Every value the key may hold, including the task pages the rail had before
 * it showed the scroll view's groups, mapped to the group that took over most
 * of each page.
 */
const STORED_PAGE: Readonly<Record<string, PanelGroup>> = {
  shape: 'shape',
  top: 'top',
  interior: 'interior',
  base: 'base',
  text: 'text',
  appearance: 'appearance',
  finishing: 'appearance',
  lid: 'top',
  features: 'top',
  style: 'appearance',
  print: 'shape',
};

export function loadLastCategory(): PanelGroup | null {
  try {
    const stored = localStorage.getItem(CATEGORY_KEY);
    return stored !== null && Object.hasOwn(STORED_PAGE, stored) ? STORED_PAGE[stored] : null;
  } catch {
    return null;
  }
}

export function saveLastCategory(category: DesignerCategory): void {
  if (category === 'selection') return;
  try {
    localStorage.setItem(CATEGORY_KEY, category);
  } catch {
    // best-effort
  }
}
