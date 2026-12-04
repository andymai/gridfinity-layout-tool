import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDesignLink } from '../utils/openDesignLink';
import { useDesignLink } from './useDesignLink';

vi.mock('../utils/openDesignLink', () => ({ openDesignLink: vi.fn() }));

describe('useDesignLink', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens the design in the address one time', async () => {
    window.history.replaceState({}, '', '/designer#design=v1.abc');
    const { rerender } = renderHook(() => useDesignLink());
    rerender();
    await vi.waitFor(() => expect(openDesignLink).toHaveBeenCalledTimes(1));
    expect(vi.mocked(openDesignLink).mock.calls[0][0]).toBe('v1.abc');
  });

  it('does nothing for an address with no design', async () => {
    window.history.replaceState({}, '', '/designer?id=one#other');
    renderHook(() => useDesignLink());
    await Promise.resolve();
    expect(openDesignLink).not.toHaveBeenCalled();
  });
});
