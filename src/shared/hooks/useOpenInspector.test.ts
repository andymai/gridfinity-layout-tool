import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMobileStore, useViewStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { useOpenInspector } from './useOpenInspector';

function openInspector(isMobile: boolean): boolean {
  return renderHook(() => useOpenInspector(isMobile)).result.current();
}

describe('useOpenInspector', () => {
  beforeEach(resetAllStores);

  describe('on a phone', () => {
    it('opens the inspector sheet and leaves the right panel alone', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      expect(openInspector(true)).toBe(true);
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
      expect(useViewStore.getState().rightPanelCollapsed).toBe(true);
    });

    it('keeps an open inspector sheet open', () => {
      useMobileStore.setState({ activeMobilePanel: 'inspector' });
      expect(openInspector(true)).toBe(false);
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
    });
  });

  describe('on a wider screen', () => {
    it('shows a hidden right panel and leaves the phone sheet alone', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      expect(openInspector(false)).toBe(true);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
      expect(useMobileStore.getState().activeMobilePanel).toBeNull();
    });

    it('keeps an open right panel open', () => {
      expect(openInspector(false)).toBe(false);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
    });

    it.each([true, false])('leaves the history tab (panel hidden: %s)', (rightPanelCollapsed) => {
      useViewStore.setState({ rightPanelCollapsed, rightPanelTab: 'history' });
      expect(openInspector(false)).toBe(true);
      expect(useViewStore.getState()).toMatchObject({
        rightPanelCollapsed: false,
        rightPanelTab: 'inspector',
      });
    });

    it('shows the panel beside a dock and keeps the collapse setting', () => {
      useViewStore.setState({ rightPanelCollapsed: true, rightPanelYielded: true });
      expect(openInspector(false)).toBe(true);
      expect(useViewStore.getState()).toMatchObject({
        rightPanelCollapsed: true,
        rightPanelPeek: true,
      });
    });

    it('keeps a panel that already shows beside a dock', () => {
      useViewStore.setState({ rightPanelYielded: true, rightPanelPeek: true });
      expect(openInspector(false)).toBe(false);
      expect(useViewStore.getState().rightPanelPeek).toBe(true);
    });
  });

  it('reads the panel state when it runs, so the caller does not render again', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useOpenInspector(false);
    });
    act(() => useViewStore.setState({ rightPanelCollapsed: true }));
    act(() => void result.current());
    expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
    expect(renders).toBe(1);
  });
});
