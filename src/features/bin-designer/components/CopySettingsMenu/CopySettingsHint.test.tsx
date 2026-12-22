import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { CopySettingsHint } from './CopySettingsHint';

vi.mock('@/features/bin-designer/store/customBinRegistry', async (original) => ({
  ...(await original<object>()),
  loadRegistry: () => [{}, {}, {}],
}));

describe('CopySettingsHint', () => {
  beforeEach(() => {
    resetAllStores();
    useSettingsStore.getState().updateSettings({ dismissedHints: [] });
    useDesignerStore.setState({
      itemKind: 'bin',
      params: DEFAULT_BIN_PARAMS,
      history: { past: [], future: [] },
    });
  });

  it('starts the copy from its button', () => {
    const onCopy = vi.fn();
    render(<CopySettingsHint align="start" onCopy={onCopy} />);
    expect(screen.queryByRole('status')).toBeNull();
    act(() => useDesignerStore.getState().setParam('wallThickness', 1.6));
    fireEvent.click(screen.getByRole('button', { name: 'Copy settings' }));
    expect(onCopy).toHaveBeenCalledOnce();
  });

  it('lines up with the end of a button near the right edge', () => {
    render(<CopySettingsHint align="end" onCopy={vi.fn()} />);
    act(() => useDesignerStore.getState().setParam('wallThickness', 1.6));
    expect(screen.getByRole('status')).toHaveClass('right-0');
  });
});
