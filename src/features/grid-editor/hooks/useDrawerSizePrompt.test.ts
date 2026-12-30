// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const collab = vi.hoisted(() => ({ isCollaborative: false }));

vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: () => ({
    isCollaborative: collab.isCollaborative,
    canEdit: true,
    shareId: collab.isCollaborative ? 'share-1' : null,
  }),
}));

import { useLayoutStore } from '@/core/store';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import type { LayoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  syncDrawerSizePromptFlags,
  useDrawerSizePrompt,
} from '@/features/grid-editor/hooks/useDrawerSizePrompt';

function asksForSize(newToPlanner = true): boolean {
  return renderHook(() => useDrawerSizePrompt(newToPlanner)).result.current.asksForSize;
}

describe('useDrawerSizePrompt', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    syncDrawerSizePromptFlags();
    collab.isCollaborative = false;
    useLayoutStore.setState({ activeLayoutId: 'layout-1' as LayoutId });
  });

  afterEach(() => {
    localStorage.clear();
    syncDrawerSizePromptFlags();
  });

  it('asks a person who is new to the planner', () => {
    expect(asksForSize()).toBe(true);
  });

  it('does not ask a person who is not new to the planner', () => {
    expect(asksForSize(false)).toBe(false);
  });

  it('does not ask when the layout has bins', () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
    expect(asksForSize()).toBe(false);
  });

  it('does not ask when the drawer has a measured size', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({
      layout: { ...layout, drawer: { ...layout.drawer, measuredMm: { width: 400, depth: 300 } } },
    });
    expect(asksForSize()).toBe(false);
  });

  it('does not ask on a shared preview', () => {
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });
    expect(asksForSize()).toBe(false);
  });

  it('does not ask in a collaborative session', () => {
    collab.isCollaborative = true;
    expect(asksForSize()).toBe(false);
  });

  it('does not ask again once the prompt is done', () => {
    localStorage.setItem('gridfinity-planner-size-prompt-done', 'true');
    syncDrawerSizePromptFlags();
    expect(asksForSize()).toBe(false);
  });

  it('markPromptDone stores the flag and stops asking', () => {
    const { result } = renderHook(() => useDrawerSizePrompt(true));
    act(() => result.current.markPromptDone());
    expect(localStorage.getItem('gridfinity-planner-size-prompt-done')).toBe('true');
    expect(result.current.asksForSize).toBe(false);
  });
});
