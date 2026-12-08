import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useCompactHeaderLinks } from './useCompactHeaderLinks';

const screen = vi.hoisted(() => ({ isDesktop: true, viewportWidth: 1440 }));
vi.mock('./useResponsive', () => ({ useResponsive: () => screen }));

describe('useCompactHeaderLinks', () => {
  it.each([
    [1440, true, false],
    [1100, true, false],
    [1099, true, true],
    [900, true, true],
    [820, false, true],
  ])('at %i px (desktop: %s) folds the links: %s', (viewportWidth, isDesktop, folds) => {
    Object.assign(screen, { viewportWidth, isDesktop });
    expect(renderHook(() => useCompactHeaderLinks()).result.current).toBe(folds);
  });
});
