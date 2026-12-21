import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { SplitLipColorOption } from '@/shared/components/SplitLipColorOption/SplitLipColorOption';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('SplitLipColorOption', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('starts unchecked', () => {
    render(<SplitLipColorOption />);
    expect(screen.getByRole('checkbox', { name: 'splitMode.extendLipColor' })).not.toBeChecked();
  });

  it('saves the option with the other settings when toggled', () => {
    render(<SplitLipColorOption />);
    const box = screen.getByRole('checkbox', { name: 'splitMode.extendLipColor' });

    fireEvent.click(box);
    expect(useSettingsStore.getState().settings.extendLipColorAcrossSplits).toBe(true);

    fireEvent.click(box);
    expect(useSettingsStore.getState().settings.extendLipColorAcrossSplits).toBe(false);
  });
});
