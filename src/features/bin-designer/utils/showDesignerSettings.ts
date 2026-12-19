import { savePanelCollapsed } from '@/design-system';
import { useDesignerStore } from '@/features/bin-designer/store';

export const DESIGNER_PANEL_KEY = 'gridfinity-designer-panel';

/**
 * Makes the designer open on its settings panel, for a link to a control in
 * it: on a desktop, an open workspace or a collapsed panel takes its place.
 */
export function showDesignerSettings(): void {
  const { ui, setCutoutEditorOpen, setBentoWorkspaceOpen } = useDesignerStore.getState();
  if (ui.cutoutEditorOpen) setCutoutEditorOpen(false);
  if (ui.bentoWorkspaceOpen) setBentoWorkspaceOpen(false);
  savePanelCollapsed(DESIGNER_PANEL_KEY, false);
}
