import { describe, expect, it } from 'vitest';
import { loadPanelCollapsed } from '@/design-system';
import { BASEPLATE_PANEL_KEY, showBaseplateSettings } from './showBaseplateSettings';

describe('showBaseplateSettings', () => {
  it('expands the settings panel that the generator opens with', () => {
    localStorage.setItem(`${BASEPLATE_PANEL_KEY}-collapsed`, '1');
    showBaseplateSettings();
    expect(loadPanelCollapsed(BASEPLATE_PANEL_KEY, true)).toBe(false);
  });
});
