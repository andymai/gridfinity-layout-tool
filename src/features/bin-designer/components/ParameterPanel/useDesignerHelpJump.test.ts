import { beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerHelpJump } from './useDesignerHelpJump';

function jump(surface: string, controlId?: string): void {
  window.dispatchEvent(
    new CustomEvent(`help-jump:${surface}`, {
      detail: controlId === undefined ? undefined : { controlId },
    })
  );
}

describe('useDesignerHelpJump', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('opens the group that holds the named control, on any designer surface', () => {
    const openGroup = vi.fn();
    renderHook(() => useDesignerHelpJump(openGroup));
    jump('binDesigner', 'bd-floor-text');
    jump('binDesigner:appearance', 'bd-wall-style');
    expect(openGroup.mock.calls).toEqual([['text'], ['appearance']]);
  });

  it('ignores a jump without a control and stops listening on unmount', () => {
    const openGroup = vi.fn();
    const { unmount } = renderHook(() => useDesignerHelpJump(openGroup));
    jump('binDesigner');
    unmount();
    jump('binDesigner', 'bd-lid');
    expect(openGroup).not.toHaveBeenCalled();
  });
});
