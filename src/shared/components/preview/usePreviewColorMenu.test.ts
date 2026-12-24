import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { usePreviewColorMenu } from './usePreviewColorMenu';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({ trackViewToolUsed: vi.fn() }));

afterEach(() => vi.clearAllMocks());

describe('usePreviewColorMenu', () => {
  it('counts the menu once it opens, whatever is picked in it', () => {
    const { result } = renderHook(() => usePreviewColorMenu('designer', true));
    expect(trackViewToolUsed).not.toHaveBeenCalled();
    act(() => result.current.setOpen(true));
    expect(vi.mocked(trackViewToolUsed).mock.calls).toEqual([['designer', 'color']]);
  });

  it('closes on Escape', () => {
    const { result } = renderHook(() => usePreviewColorMenu('baseplate', true));
    act(() => result.current.setOpen(true));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(result.current.open).toBe(false);
  });
});
