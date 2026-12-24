import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_SETTINGS, useSettingsStore } from '@/core/store';
import { LabelSheetsOption } from './LabelSheetsOption';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('LabelSheetsOption', () => {
  afterEach(() => {
    useSettingsStore.getState().updateSetting('labelSheets', DEFAULT_SETTINGS.labelSheets);
  });

  it('starts unchecked, with shared sheets', () => {
    render(<LabelSheetsOption />);
    expect(
      screen.getByRole('checkbox', { name: 'layoutExport.labelSheets.perDesign' })
    ).not.toBeChecked();
  });

  it('keeps each design on its own sheets once checked, and shares them again when cleared', () => {
    render(<LabelSheetsOption />);
    const box = screen.getByRole('checkbox', { name: 'layoutExport.labelSheets.perDesign' });

    fireEvent.click(box);
    expect(useSettingsStore.getState().settings.labelSheets).toBe('perDesign');

    fireEvent.click(box);
    expect(useSettingsStore.getState().settings.labelSheets).toBe('mixed');
  });
});
