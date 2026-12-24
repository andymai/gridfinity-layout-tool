import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useViewStore } from '@/core/store/view';
import type { JumpOptions } from '@/shared/help/helpJumpDispatcher';
import { HELP_JUMP_ANY_EVENT, jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { resetAllStores } from '@/test/testUtils';
import { useToolPanelFit } from './useToolPanelFit';

const view = () => useViewStore.getState();
const helpJump = (): void => {
  window.dispatchEvent(new CustomEvent(HELP_JUMP_ANY_EVENT, { detail: { controlId: 'height' } }));
};

beforeEach(() => {
  resetAllStores();
});

describe('useToolPanelFit', () => {
  it('keeps the panel as it is with no dock', () => {
    const { result } = renderHook(() => useToolPanelFit());
    expect(result.current).toEqual({ widthCap: undefined, yielded: undefined });
  });

  it('caps the panel at the room that a dock leaves', () => {
    const { result } = renderHook(() => useToolPanelFit());
    act(() => view().setLeftPanelRoom(388));
    expect(result.current.widthCap).toBe(388);
    act(() => view().setLeftPanelRoom(null));
    expect(result.current.widthCap).toBeUndefined();
  });

  it('gives the panel a toggle while a dock needs its room', () => {
    const { result } = renderHook(() => useToolPanelFit());
    act(() => view().setLeftPanelYielded(true));
    expect(result.current.yielded).toMatchObject({ shown: false });
    act(() => result.current.yielded?.onToggle());
    expect(result.current.yielded).toMatchObject({ shown: true });
    expect(view().leftPanelCollapsed).toBe(false);
  });

  it('shows a panel behind its rail when Help points at a control, and leaves a shown panel alone', () => {
    renderHook(() => useToolPanelFit());
    helpJump();
    expect(view()).toMatchObject({ leftPanelPeek: false, leftPanelCollapsed: false });
    act(() => view().setLeftPanelYielded(true));
    act(helpJump);
    expect(view().leftPanelPeek).toBe(true);
    act(helpJump);
    expect(view().leftPanelPeek).toBe(true);
  });

  it('keeps a panel behind its rail for a jump that only follows along', () => {
    renderHook(() => useToolPanelFit());
    act(() => view().setLeftPanelYielded(true));
    const jump = (options: JumpOptions) =>
      act(() => {
        void jumpToHelpTarget({ surface: 'binDesigner', controlId: 'height' }, options);
      });
    jump({ focus: false, opensPanel: false });
    expect(view().leftPanelPeek).toBe(false);
    jump({ focus: false });
    expect(view().leftPanelPeek).toBe(true);
  });

  it('leaves a panel open that something else opened for the same jump', () => {
    renderHook(() => useToolPanelFit());
    act(() => view().setLeftPanelYielded(true));
    act(() => {
      view().toggleLeftPanel();
      helpJump();
    });
    expect(view().leftPanelPeek).toBe(true);
  });

  it('stops its Help listener when the panel leaves', () => {
    const { unmount } = renderHook(() => useToolPanelFit());
    act(() => view().setLeftPanelYielded(true));
    unmount();
    helpJump();
    expect(view().leftPanelPeek).toBe(false);
  });
});
