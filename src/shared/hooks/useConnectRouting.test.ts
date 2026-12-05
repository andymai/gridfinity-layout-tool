import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useConnectRouting } from './useConnectRouting';

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('useConnectRouting', () => {
  it('is on for /connect with a query, and off for another path', () => {
    window.history.replaceState(null, '', '/connect?request=abc');
    expect(renderHook(() => useConnectRouting()).result.current.isConnectRoute).toBe(true);
    window.history.replaceState(null, '', '/connections');
    expect(renderHook(() => useConnectRouting()).result.current.isConnectRoute).toBe(false);
  });

  it('follows a history change', () => {
    const { result } = renderHook(() => useConnectRouting());
    expect(result.current.isConnectRoute).toBe(false);
    act(() => {
      window.history.pushState(null, '', '/connect/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current.isConnectRoute).toBe(true);
  });
});
