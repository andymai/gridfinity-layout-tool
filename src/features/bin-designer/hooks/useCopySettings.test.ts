import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { err, ok, storageUnavailable } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { resetAllStores } from '@/test/testUtils';
import { useDesignPreviewStore } from '../store/designPreview';
import { useDesignerStore } from '../store/designer';
import { useCopySettings, useCopySettingsCommandBridge } from './useCopySettings';

const saveFirst = vi.hoisted(() => vi.fn());
vi.mock('../utils/saveFirstDesign', () => ({ saveFirstDesign: saveFirst }));

const ui = () => useDesignerStore.getState().ui;

describe('useCopySettings', () => {
  beforeEach(() => {
    resetAllStores();
    saveFirst.mockReset();
    useToastStore.setState({ toasts: [] });
    useDesignPreviewStore.setState(useDesignPreviewStore.getInitialState());
    useDesignerStore.setState({ itemKind: 'bin', currentDesignId: null, designName: 'New bin' });
    useDesignerStore.getState().setSettingsSyncTargets(null);
  });

  it('saves an unsaved bin once, then opens with it as the target', async () => {
    saveFirst.mockImplementation(async () => {
      await Promise.resolve();
      useDesignerStore.setState({ currentDesignId: 'saved' });
      return ok({ id: 'saved' });
    });
    const { result } = renderHook(() => useCopySettings());
    await act(async () => {
      await Promise.all([result.current.fromAnother('panel'), result.current.fromAnother('panel')]);
    });
    expect(saveFirst).toHaveBeenCalledOnce();
    expect(saveFirst.mock.calls[0][0]).toBe('New bin');
    expect(ui().settingsSyncTargets).toEqual(['saved']);
  });

  it('opens nothing when the save fails or another design opened meanwhile', async () => {
    const { result } = renderHook(() => useCopySettings());
    saveFirst.mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
    await act(() => result.current.fromAnother('panel'));
    expect(ui().settingsSyncTargets).toBeNull();
    expect(useToastStore.getState().toasts).toHaveLength(1);
    saveFirst.mockImplementationOnce(() => {
      useDesignerStore.setState({ currentDesignId: 'another' });
      return Promise.resolve(ok({ id: 'saved' }));
    });
    await act(() => result.current.fromAnother('panel'));
    expect(ui().settingsSyncTargets).toBeNull();
  });

  it('opens from the command palette', () => {
    useDesignerStore.setState({ currentDesignId: 'open' });
    renderHook(() => useCopySettingsCommandBridge());
    act(() => void window.dispatchEvent(new CustomEvent('bin-designer:copy-settings-to')));
    expect(ui().settingsSyncOpened).toEqual({ way: 'command_palette', direction: 'to' });
    act(() => void window.dispatchEvent(new CustomEvent('bin-designer:copy-settings-from')));
    expect(ui().settingsSyncTargets).toEqual(['open']);
  });
});
