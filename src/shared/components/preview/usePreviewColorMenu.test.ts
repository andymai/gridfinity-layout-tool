import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePreviewColorMenu } from './usePreviewColorMenu';

function openMenu(isDesktop: boolean) {
  const hook = renderHook(() => usePreviewColorMenu(isDesktop));
  act(() => hook.result.current.setOpen(true));
  return hook;
}

describe('usePreviewColorMenu', () => {
  it('closes on Escape', () => {
    const { result } = openMenu(false);
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(result.current.open).toBe(false);
  });

  it('closes on a desktop click outside its area and stays open for one inside', () => {
    const { result } = openMenu(true);
    const inside = document.createElement('div');
    document.body.append(inside);
    Object.assign(result.current.desktopRef, { current: inside });

    act(() => {
      inside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(result.current.open).toBe(true);

    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(result.current.open).toBe(false);
    inside.remove();
  });

  it('leaves outside clicks to the mobile backdrop', () => {
    const { result } = openMenu(false);
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(result.current.open).toBe(true);
  });
});
