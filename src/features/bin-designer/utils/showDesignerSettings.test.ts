import { beforeEach, describe, expect, it } from 'vitest';
import { loadPanelCollapsed } from '@/design-system';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { DESIGNER_PANEL_KEY, showDesignerSettings } from './showDesignerSettings';

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
});

describe('showDesignerSettings', () => {
  it('closes the workspace that takes the place of the settings, and expands the panel', () => {
    localStorage.setItem(`${DESIGNER_PANEL_KEY}-collapsed`, '1');
    useDesignerStore.getState().setBentoWorkspaceOpen(true);
    showDesignerSettings();
    expect(useDesignerStore.getState().ui.bentoWorkspaceOpen).toBe(false);
    expect(loadPanelCollapsed(DESIGNER_PANEL_KEY, true)).toBe(false);

    useDesignerStore.getState().setCutoutEditorOpen(true, 'raised');
    showDesignerSettings();
    expect(useDesignerStore.getState().ui).toMatchObject({
      cutoutEditorOpen: false,
      cutoutTarget: 'bin',
    });
  });
});
