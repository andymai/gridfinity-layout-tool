import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import type { CustomBinRef } from '@/features/bin-designer/store/customBinRegistry';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { CopySettingsMenu } from './CopySettingsMenu';

const registry = vi.hoisted(() => ({ refs: [] as Partial<CustomBinRef>[] }));
vi.mock('@/features/bin-designer/store/customBinRegistry', async (original) => ({
  ...(await original<object>()),
  loadRegistry: () => registry.refs,
}));

const HINT = /^Want the same settings/;
const ui = () => useDesignerStore.getState().ui;
const editBin = (): void => act(() => useDesignerStore.getState().setParam('wallThickness', 1.6));

describe('CopySettingsMenu', () => {
  beforeEach(() => {
    resetAllStores();
    useSettingsStore.getState().updateSettings({ dismissedHints: [] });
    useDesignerStore.setState({
      itemKind: 'bin',
      params: DEFAULT_BIN_PARAMS,
      currentDesignId: 'open',
      history: { past: [], future: [] },
      ui: DEFAULT_UI_STATE,
    });
    registry.refs = [{}, { kind: 'bin' }, {}];
  });

  it('offers both directions', () => {
    render(<CopySettingsMenu variant="row" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy settings' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'From another design' }));
    expect(ui().settingsSyncTargets).toEqual(['open']);
    expect(ui().settingsSyncOpened).toEqual({ way: 'panel', direction: 'from' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy settings' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'To other designs' }));
    expect(ui().settingsSyncTargets).toEqual([]);
    expect(ui().settingsSyncOpened).toEqual({ way: 'panel', direction: 'to' });
  });

  it('shows the hint after an edit, and never again once dismissed', () => {
    const { unmount } = render(<CopySettingsMenu variant="header" />);
    expect(screen.queryByText(HINT)).toBeNull();
    editBin();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(HINT)).toBeNull();
    unmount();
    render(<CopySettingsMenu variant="header" />);
    editBin();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('shows no hint with fewer than three bins', () => {
    registry.refs = [{}, {}, { kind: 'toolRack' }];
    render(<CopySettingsMenu variant="header" />);
    editBin();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('retires the hint once the menu opens', () => {
    render(<CopySettingsMenu variant="header" />);
    editBin();
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy settings' })[0]);
    expect(screen.queryByText(HINT)).toBeNull();
  });
});
