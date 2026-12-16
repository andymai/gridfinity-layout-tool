import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createLayoutWithSettings } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { mm } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { DefaultsTab } from './DefaultsTab';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function copyFrom(layout: Parameters<typeof createTestLayout>[0]) {
  useLayoutStore.setState({ layout: createTestLayout(layout) });
  render(<DefaultsTab />);
  fireEvent.click(screen.getByRole('button', { name: 'settings.copyFromCurrentLayout' }));
  fireEvent.click(screen.getByRole('button', { name: 'settings.confirmCopyFromLayout.confirm' }));
  return createLayoutWithSettings(useSettingsStore.getState().settings);
}

describe('copying the layout defaults from the open layout', () => {
  beforeEach(() => resetAllStores());

  it('starts a new layout on the same units and the same bed', () => {
    const open = {
      gridUnitMm: mm(40),
      heightUnitMm: mm(5),
      printBedSize: mm(220),
      printBedDepth: mm(250),
    };
    expect(copyFrom(open)).toMatchObject(open);
  });

  it('drops the depth of an older default when the bed is square', () => {
    useSettingsStore.getState().updateSettings({ defaultPrintBedDepth: 300 });
    const copied = copyFrom({ printBedSize: mm(220), printBedDepth: undefined });
    expect(copied.printBedSize).toBe(220);
    expect(copied.printBedDepth).toBeUndefined();
  });
});
