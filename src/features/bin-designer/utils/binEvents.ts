/**
 * The `designer` events are about bins only, but tool racks and imported models
 * open on the same canvas and use the same tools.
 */

import {
  trackSizeEdit,
  trackSplitView,
  trackViewToolUsed,
} from '@/shared/analytics/posthog/editorEvents';
import type { SizeField, SizeInput, ViewTool } from '@/shared/analytics/posthog/editorEvents';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { SplitViewMode } from '@/features/bin-designer/types';

const showsBin = (): boolean => useDesignerStore.getState().itemKind === 'bin';

export function trackBinTool(tool: ViewTool): void {
  if (showsBin()) trackViewToolUsed('designer', tool);
}

export function trackBinSplitView(from: SplitViewMode, to: SplitViewMode): void {
  if (showsBin()) trackSplitView('designer', from, to);
}

export function trackBinSizeEdit(field: SizeField, input: SizeInput): void {
  if (showsBin()) trackSizeEdit('designer', field, input);
}
