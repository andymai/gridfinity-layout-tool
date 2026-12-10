import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { PreviewBackgroundPicker } from './PreviewBackgroundPicker';

const background = () => useSettingsStore.getState().settings.previewBackground;

describe('PreviewBackgroundPicker', () => {
  afterEach(() => {
    act(() => useSettingsStore.getState().resetSettingKeys(['previewBackground']));
  });

  it('marks the theme default as the current choice', () => {
    render(<PreviewBackgroundPicker />);
    expect(screen.getByText('Background')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Theme default color' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('sets a preset and keeps the title out of the Settings section', () => {
    render(<PreviewBackgroundPicker showTitle={false} />);
    expect(screen.queryByText('Background')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'White color' }));
    expect(background()).toBe('#ffffff');
    expect(screen.getByRole('option', { name: 'White color' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('applies a typed hex color on Enter', () => {
    render(<PreviewBackgroundPicker />);
    const input = screen.getByRole('textbox', { name: 'Background hex color' });
    fireEvent.change(input, { target: { value: '1E3A5F' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(background()).toBe('#1e3a5f');
    expect(input).toHaveValue('#1e3a5f');
  });

  it('refuses a malformed hex color and keeps the current background', () => {
    render(<PreviewBackgroundPicker />);
    const input = screen.getByRole('textbox', { name: 'Background hex color' });
    fireEvent.change(input, { target: { value: 'navy' } });
    fireEvent.blur(input);
    expect(background()).toBe('theme');
    expect(screen.getByText('Enter a hex color, such as #3d5a80')).toBeInTheDocument();
  });

  it('clears a malformed hex draft when a preset is picked', () => {
    render(<PreviewBackgroundPicker />);
    const input = screen.getByRole('textbox', { name: 'Background hex color' });
    fireEvent.change(input, { target: { value: 'navy' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('option', { name: 'White color' }));
    expect(background()).toBe('#ffffff');
    expect(input).toHaveValue('#ffffff');
    expect(screen.queryByText('Enter a hex color, such as #3d5a80')).not.toBeInTheDocument();
  });

  it('drops an emptied hex field without an error', () => {
    act(() => useSettingsStore.getState().updateSetting('previewBackground', '#3d5a80'));
    render(<PreviewBackgroundPicker />);
    const input = screen.getByRole('textbox', { name: 'Background hex color' });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(background()).toBe('#3d5a80');
    expect(input).toHaveValue('#3d5a80');
    expect(screen.queryByText('Enter a hex color, such as #3d5a80')).not.toBeInTheDocument();
  });

  it('applies the native color picker live', () => {
    render(<PreviewBackgroundPicker />);
    fireEvent.change(screen.getByLabelText('Pick a custom background color'), {
      target: { value: '#4f6b58' },
    });
    expect(background()).toBe('#4f6b58');
  });
});
