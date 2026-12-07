import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSettingsStore } from '@/core/store';
import { AppSplitModeControl } from './AppSplitModeControl';

describe('AppSplitModeControl', () => {
  beforeEach(() => {
    useSettingsStore.getState().updateSetting('splitMode', 'equal');
  });

  it('shows the app-wide split mode, equal pieces by default', () => {
    render(<AppSplitModeControl />);
    expect(screen.getByRole('radio', { name: 'Equal pieces' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it('switches the app-wide setting to grid lines', async () => {
    render(<AppSplitModeControl />);
    await userEvent.click(screen.getByRole('radio', { name: 'Along grid lines' }));
    expect(useSettingsStore.getState().settings.splitMode).toBe('gridLines');
  });

  it('leaves out the hint when asked', () => {
    render(<AppSplitModeControl withHint={false} />);
    expect(screen.queryByText(/A bin design can choose/)).not.toBeInTheDocument();
  });
});
