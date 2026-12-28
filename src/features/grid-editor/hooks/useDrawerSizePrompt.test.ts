// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PostHog } from 'posthog-js';

const collab = vi.hoisted(() => ({ isCollaborative: false }));

vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: () => ({
    isCollaborative: collab.isCollaborative,
    canEdit: true,
    shareId: collab.isCollaborative ? 'share-1' : null,
  }),
}));

vi.mock('@/shared/analytics/posthog/init', () => ({
  getPosthogInstance: vi.fn(),
  whenPosthogReady: vi.fn(() => Promise.resolve(null)),
}));

import { useLayoutStore } from '@/core/store';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import type { LayoutId } from '@/core/types';
import { getPosthogInstance, whenPosthogReady } from '@/shared/analytics/posthog/init';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  _resetDrawerSizePromptFlagCache,
  syncDrawerSizePromptFlags,
  useDrawerSizePrompt,
} from '@/features/grid-editor/hooks/useDrawerSizePrompt';

const getFeatureFlag = vi.fn();

function posthogAnswering(value: unknown): void {
  getFeatureFlag.mockReturnValue(value);
  vi.mocked(getPosthogInstance).mockReturnValue({
    onFeatureFlags: (cb: () => void) => cb(),
    getFeatureFlag,
  } as unknown as PostHog);
}

describe('useDrawerSizePrompt', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    syncDrawerSizePromptFlags();
    _resetDrawerSizePromptFlagCache();
    collab.isCollaborative = false;
    getFeatureFlag.mockReset();
    vi.mocked(whenPosthogReady).mockResolvedValue(null);
    posthogAnswering('ask');
    useLayoutStore.setState({ activeLayoutId: 'layout-1' as LayoutId });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    syncDrawerSizePromptFlags();
    _resetDrawerSizePromptFlagCache();
  });

  it('is pending, then ask when the flag says ask', async () => {
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('pending');
    await waitFor(() => expect(result.current.arm).toBe('ask'));
    expect(getFeatureFlag).toHaveBeenCalledWith('drawer-size-first');
  });

  it('is pending, then control when the flag says control', async () => {
    posthogAnswering('control');
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('pending');
    await waitFor(() => expect(result.current.arm).toBe('control'));
  });

  it('is none when the person is not new to the planner', () => {
    const { result } = renderHook(() => useDrawerSizePrompt(false));
    expect(result.current.arm).toBe('none');
    expect(getPosthogInstance).not.toHaveBeenCalled();
    expect(whenPosthogReady).not.toHaveBeenCalled();
  });

  it('is none when the layout has bins', () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('none');
    expect(getPosthogInstance).not.toHaveBeenCalled();
  });

  it('is none when the drawer has a measured size', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({
      layout: { ...layout, drawer: { ...layout.drawer, measuredMm: { width: 400, depth: 300 } } },
    });
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('none');
    expect(getPosthogInstance).not.toHaveBeenCalled();
  });

  it('is none on a shared preview', () => {
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('none');
    expect(getPosthogInstance).not.toHaveBeenCalled();
  });

  it('is none in a collaborative session', () => {
    collab.isCollaborative = true;
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('none');
    expect(getPosthogInstance).not.toHaveBeenCalled();
  });

  it('is none once the prompt is done', () => {
    localStorage.setItem('gridfinity-planner-size-prompt-done', 'true');
    syncDrawerSizePromptFlags();
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('none');
    expect(getPosthogInstance).not.toHaveBeenCalled();
  });

  it('markPromptDone stores the flag and turns the arm to none', async () => {
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    await waitFor(() => expect(result.current.arm).toBe('ask'));
    act(() => result.current.markPromptDone());
    expect(localStorage.getItem('gridfinity-planner-size-prompt-done')).toBe('true');
    expect(result.current.arm).toBe('none');
  });

  it('gives control when the lookup fails', async () => {
    vi.mocked(getPosthogInstance).mockReturnValue(null);
    vi.mocked(whenPosthogReady).mockRejectedValue(new Error('blocked'));
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    await waitFor(() => expect(result.current.arm).toBe('control'));
  });

  it('gives control when the lookup takes more than 2 seconds', async () => {
    vi.useFakeTimers();
    vi.mocked(getPosthogInstance).mockReturnValue({
      onFeatureFlags: vi.fn(),
      getFeatureFlag,
    } as unknown as PostHog);
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    expect(result.current.arm).toBe('pending');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(result.current.arm).toBe('pending');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.arm).toBe('control');
  });
});
