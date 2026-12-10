import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { PreviewColorChoices } from './PreviewColorChoices';

const COLORS = [
  { color: '#ff0000', nameKey: 'colors.filament.red' },
  { color: '#800080', nameKey: 'colors.filament.purple' },
];

describe('PreviewColorChoices', () => {
  afterEach(() => {
    act(() => useSettingsStore.getState().resetSettingKeys(['previewBackground']));
  });

  it('lists the model colors above the background colors', () => {
    const onColorSelect = vi.fn();
    render(
      <PreviewColorChoices
        colors={COLORS}
        previewColor="#ff0000"
        onColorSelect={onColorSelect}
        label="Model colors"
      />
    );
    const [model, backdrop] = screen.getAllByRole('listbox');
    expect(model).toHaveAccessibleName('Model colors');
    expect(backdrop).toHaveAccessibleName('Background colors');

    fireEvent.click(screen.getByRole('option', { name: 'Purple color' }));
    expect(onColorSelect).toHaveBeenCalledWith('#800080');
    expect(useSettingsStore.getState().settings.previewBackground).toBe('theme');
  });

  it('offers only the background colors when the model colors come from elsewhere', () => {
    render(
      <PreviewColorChoices
        colors={COLORS}
        previewColor="#ff0000"
        onColorSelect={vi.fn()}
        label="Model colors"
        backgroundOnly
      />
    );
    expect(screen.getAllByRole('listbox')).toHaveLength(1);
    expect(screen.queryByRole('option', { name: 'Purple color' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Charcoal color' }));
    expect(useSettingsStore.getState().settings.previewBackground).toBe('#34363b');
  });
});
