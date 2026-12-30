import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useMobileStore } from '@/core/store/mobile';
import { helpJumpEventName, whenJumpReady } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
import { useMobileHelpJump } from '@/shell/Mobile/useMobileHelpJump';

const jumpTo = (surface: string): void =>
  void window.dispatchEvent(new CustomEvent(helpJumpEventName(surface)));
const panel = (): string | null => useMobileStore.getState().activeMobilePanel;

describe('useMobileHelpJump', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it.each([
    ['sidebar:grid-size', 'settings'],
    ['sidebar:physical-units', 'settings'],
    ['sidebar:layers', 'layers'],
    ['sidebar:categories', 'categories'],
  ])('opens for %s the sheet %s', (surface, sheet) => {
    renderHook(() => useMobileHelpJump());
    jumpTo(surface);
    expect(panel()).toBe(sheet);
  });

  it('opens the list of layers, not the tools beside it', () => {
    useMobileStore.getState().setMobileLayersTab('tools');
    renderHook(() => useMobileHelpJump());
    jumpTo('sidebar:layers');
    expect(useMobileStore.getState().mobileLayersTab).toBe('layers');
  });

  it('is ready for jumps only while it is mounted', async () => {
    const { unmount } = renderHook(() => useMobileHelpJump());
    expect(await whenJumpReady('layout', 0)).toBe(true);
    unmount();
    expect(await whenJumpReady('layout', 0)).toBe(false);
    jumpTo('sidebar:layers');
    expect(panel()).toBeNull();
  });
});
