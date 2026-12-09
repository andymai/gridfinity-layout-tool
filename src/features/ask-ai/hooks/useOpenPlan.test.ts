import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { PlanView } from '@/agent/contract';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { err, ok, storageQuotaExceeded } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { saveLayoutWithMetadata } from '@/core/storage';
import type * as Storage from '@/core/storage';
import type { SaveResult } from '@/core/storage';
import { importPlanLink } from '@/core/storage/planLinkImport';
import { layoutId } from '@/core/types';
import { getCollabMode } from '@/shared/hooks/useCollabMode';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { useOpenPlan } from './useOpenPlan';

vi.mock('@/core/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof Storage>()),
  saveLayoutWithMetadata: vi.fn(),
}));
vi.mock('@/core/storage/planLinkImport', () => ({ importPlanLink: vi.fn() }));

const plan: PlanView = {
  handle: '0a1b2c3d',
  title: 'Workbench',
  grid: { width: 6, depth: 4 },
  bins: [],
  stashed: [],
  link: 'https://gridfinitylayouttool.com/#plan=v1.abc',
};
const planLayout = createTestLayout({ name: 'Workbench' });
const desk = createTestLayout({ name: 'Desk' });

beforeEach(() => {
  resetAllStores();
  localStorage.removeItem('gridfinity:ask-ai-plan-opened-once');
  useAskAiPrefs.setState({ openedPlanOnce: false });
  vi.mocked(importPlanLink).mockResolvedValue({ layout: planLayout, errors: [], unlinked: 0 });
  useLayoutStore.getState().importLayout(desk, layoutId('desk'), 'init');
  const library = useLibraryStore.getState().library;
  useLibraryStore.setState({
    library: {
      ...library,
      activeLayoutId: layoutId('desk'),
      entries: [
        {
          id: layoutId('desk'),
          name: 'Desk',
          createdAt: 1,
          modifiedAt: 2,
          preview: {
            drawerWidth: desk.drawer.width,
            drawerDepth: desk.drawer.depth,
            drawerHeight: desk.drawer.height,
            binCount: 0,
            layerCount: 1,
            binMap: [],
          },
          cloudShare: { id: 'room', deleteToken: 'd'.repeat(32), sharedAt: 1, permission: 'edit' },
        },
      ],
    },
  });
});

describe('useOpenPlan', () => {
  it('saves the open layout first, then opens the plan as a preview off its collab room', async () => {
    const saved: string[] = [];
    vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, layout, library) => {
      saved.push(layout.name);
      return Promise.resolve(ok({ library } as SaveResult));
    });
    const { result } = renderHook(() => useOpenPlan());
    let opened = false;
    await act(async () => {
      opened = await result.current(plan);
    });
    expect(opened).toBe(true);
    expect(saved).toEqual(['Desk']);
    expect(useLayoutStore.getState()).toMatchObject({
      activeLayoutId: SHARED_PREVIEW_ID,
      layout: { name: 'Workbench' },
    });
    expect(useSharedPreviewStore.getState().sharedPreview).toMatchObject({ source: 'plan' });
    expect(getCollabMode()).toEqual({ isCollaborative: false, canEdit: true, shareId: null });
    expect(useAskAiPrefs.getState().openedPlanOnce).toBe(true);
  });

  it('drops the address of a cloud share, so the share does not load again over the plan', async () => {
    useLayoutStore.getState().importLayout(desk, SHARED_PREVIEW_ID, 'init');
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(desk, 'Desk', 'Ann', 'Abc123def456', 'edit');
    window.history.replaceState(null, '', '/l/Abc123def456');
    const { result } = renderHook(() => useOpenPlan());
    await act(async () => {
      await result.current(plan);
    });
    expect(window.location.pathname).toBe('/');
    expect(useSharedPreviewStore.getState().sharedPreview).toMatchObject({ source: 'plan' });
  });

  it('keeps the address of the reader own layout', async () => {
    vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, _layout, library) =>
      Promise.resolve(ok({ library } as SaveResult))
    );
    window.history.replaceState(null, '', '/l/Abc123def456/desk');
    const { result } = renderHook(() => useOpenPlan());
    await act(async () => {
      await result.current(plan);
    });
    expect(window.location.pathname).toBe('/l/Abc123def456/desk');
  });

  it('says when some bins open as plain bins, and says nothing when all link', async () => {
    const { result } = renderHook(() => useOpenPlan());
    await act(async () => {
      await result.current(plan);
    });
    const plainText = 'Some bins open as plain bins';
    const texts = () => useToastStore.getState().toasts.map((toast) => toast.message);
    expect(texts().some((text) => text.startsWith(plainText))).toBe(false);
    vi.mocked(importPlanLink).mockResolvedValue({ layout: planLayout, errors: [], unlinked: 2 });
    await act(async () => {
      await result.current(plan);
    });
    expect(texts().some((text) => text.startsWith(plainText))).toBe(true);
  });

  it('keeps the open layout when its save fails', async () => {
    vi.mocked(saveLayoutWithMetadata).mockResolvedValue(err(storageQuotaExceeded()));
    const { result } = renderHook(() => useOpenPlan());
    let opened = true;
    await act(async () => {
      opened = await result.current(plan);
    });
    expect(opened).toBe(false);
    expect(useLayoutStore.getState()).toMatchObject({
      activeLayoutId: 'desk',
      layout: { name: 'Desk' },
    });
    expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
    expect(useAskAiPrefs.getState().openedPlanOnce).toBe(false);
  });
});
