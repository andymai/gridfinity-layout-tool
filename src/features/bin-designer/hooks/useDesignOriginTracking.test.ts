import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  clearDesignOrigin,
  setDesignOrigin,
  useDesignOriginStore,
} from '@/core/store/designOrigin';
import { binId, layoutId } from '@/core/types';
import { useDesignerStore } from '../store/designer';
import { useDesignOriginTracking } from './useDesignOriginTracking';

describe('useDesignOriginTracking', () => {
  beforeEach(() => {
    clearDesignOrigin();
    useDesignerStore.setState({ currentDesignId: 'earlier' });
  });

  it('ends the trip back when the designer opens a design after the bin design', () => {
    setDesignOrigin({ layoutId: layoutId('kitchen'), binId: binId('bin-1'), designId: 'deep' });
    renderHook(() => useDesignOriginTracking());
    expect(useDesignOriginStore.getState().origin).not.toBeNull();

    act(() => useDesignerStore.setState({ currentDesignId: 'deep' }));
    expect(useDesignOriginStore.getState().opened).toBe(true);

    act(() => useDesignerStore.setState({ currentDesignId: 'other' }));
    expect(useDesignOriginStore.getState().origin).toBeNull();
  });
});
