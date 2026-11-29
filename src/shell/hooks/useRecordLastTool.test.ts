// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { LANDING_STORAGE_KEY } from '@/shell/defaultLanding';
import { useRecordLastTool } from './useRecordLastTool';

const LAYOUT = { isDesignerRoute: false, isBaseplateRoute: false, isNonLayoutRoute: false };
const DESIGNER = { isDesignerRoute: true, isBaseplateRoute: false, isNonLayoutRoute: true };
const BASEPLATE = { isDesignerRoute: false, isBaseplateRoute: true, isNonLayoutRoute: true };
const COMMUNITY = { isDesignerRoute: false, isBaseplateRoute: false, isNonLayoutRoute: true };

describe('useRecordLastTool', () => {
  beforeEach(() => {
    localStorage.removeItem(LANDING_STORAGE_KEY);
  });

  it('records each tool the route changes to', () => {
    const { rerender } = renderHook((route) => useRecordLastTool(route), {
      initialProps: DESIGNER,
    });
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('designer');

    rerender(BASEPLATE);
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('baseplate');

    rerender(LAYOUT);
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('layout');
  });

  it('keeps the last tool on a page that is not a tool', () => {
    const { rerender } = renderHook((route) => useRecordLastTool(route), {
      initialProps: BASEPLATE,
    });
    rerender(COMMUNITY);
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBe('baseplate');
  });

  it('records nothing on a first page that is not a tool', () => {
    renderHook(() => useRecordLastTool(COMMUNITY));
    expect(localStorage.getItem(LANDING_STORAGE_KEY)).toBeNull();
  });
});
