// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const responsive = vi.hoisted(() => ({ isDesktop: true }));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({
    isDesktop: responsive.isDesktop,
    isMobile: !responsive.isDesktop,
    isTablet: false,
  }),
}));

vi.mock('@/features/bin-designer/hooks/firstVisitChooserFlag', () => ({
  getFirstVisitChooserVariant: vi.fn(),
}));

import { getFirstVisitChooserVariant } from '@/features/bin-designer/hooks/firstVisitChooserFlag';
import { syncDesignerFirstRunFlags } from '@/features/bin-designer/hooks/useDesignerFirstRun';
import {
  syncFirstVisitChooserFlags,
  useFirstVisitChooser,
} from '@/features/bin-designer/hooks/useFirstVisitChooser';
import { markNewDesignerLanding } from '@/shared/utils/newDesignerLanding';

describe('useFirstVisitChooser', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    syncDesignerFirstRunFlags();
    syncFirstVisitChooserFlags();
    responsive.isDesktop = true;
    vi.mocked(getFirstVisitChooserVariant).mockReset();
    vi.mocked(getFirstVisitChooserVariant).mockResolvedValue('chooser');
  });

  it('is none without the landing marker and never looks up the flag', () => {
    const { result } = renderHook(() => useFirstVisitChooser());
    expect(result.current.arm).toBe('none');
    expect(getFirstVisitChooserVariant).not.toHaveBeenCalled();
  });

  it('is none on a viewport that is not desktop', () => {
    markNewDesignerLanding();
    responsive.isDesktop = false;
    const { result } = renderHook(() => useFirstVisitChooser());
    expect(result.current.arm).toBe('none');
    expect(getFirstVisitChooserVariant).not.toHaveBeenCalled();
  });

  it('is none once the quick-start was seen', () => {
    markNewDesignerLanding();
    localStorage.setItem('gridfinity-designer-quickstart-seen', 'true');
    syncDesignerFirstRunFlags();
    const { result } = renderHook(() => useFirstVisitChooser());
    expect(result.current.arm).toBe('none');
    expect(getFirstVisitChooserVariant).not.toHaveBeenCalled();
  });

  it('is pending, then the arm the lookup resolves', async () => {
    markNewDesignerLanding();
    const { result } = renderHook(() => useFirstVisitChooser());
    expect(result.current.arm).toBe('pending');
    await waitFor(() => expect(result.current.arm).toBe('chooser'));
  });

  it('resolves control', async () => {
    markNewDesignerLanding();
    vi.mocked(getFirstVisitChooserVariant).mockResolvedValue('control');
    const { result } = renderHook(() => useFirstVisitChooser());
    await waitFor(() => expect(result.current.arm).toBe('control'));
  });

  it('is none after markChooserSeen', async () => {
    markNewDesignerLanding();
    const { result } = renderHook(() => useFirstVisitChooser());
    await waitFor(() => expect(result.current.arm).toBe('chooser'));

    act(() => result.current.markChooserSeen());

    expect(result.current.arm).toBe('none');
    expect(localStorage.getItem('gridfinity-designer-chooser-seen')).toBe('true');

    const { result: later } = renderHook(() => useFirstVisitChooser());
    expect(later.current.arm).toBe('none');
  });
});
