import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { PlanView } from '@/agent/contract';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { err, ok, storageQuotaExceeded } from '@/core/result';
import { queueLibraryWrite, useLayoutStore, useLibraryStore } from '@/core/store';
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
const garagePlan = createTestLayout({ name: 'Garage' });

function renderOpenPlan(): () => ReturnType<typeof useOpenPlan> {
  const latest: { current: ReturnType<typeof useOpenPlan> | null } = { current: null };
  function Harness(): ReactNode {
    const value = useOpenPlan();
    latest.current = value;
    return value.replaceDialog;
  }
  render(createElement(Harness));
  return () => {
    if (latest.current === null) throw new Error('useOpenPlan did not render');
    return latest.current;
  };
}

async function openOnce(
  hook: () => ReturnType<typeof useOpenPlan>,
  layout = planLayout
): Promise<boolean> {
  vi.mocked(importPlanLink).mockResolvedValue({ layout, errors: [], unlinked: 0 });
  let opened = false;
  await act(async () => {
    opened = await hook().openPlan(plan);
  });
  return opened;
}

function editOpenPlan(): void {
  useLayoutStore.setState((state) => ({
    layout: { ...state.layout, drawer: { ...state.layout.drawer, width: 999 } },
  }));
}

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
      opened = await result.current.openPlan(plan);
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
      await result.current.openPlan(plan);
    });
    expect(window.location.pathname).toBe('/');
    expect(useSharedPreviewStore.getState().sharedPreview).toMatchObject({ source: 'plan' });
  });

  it('asks before it replaces an edited shared layout', async () => {
    useLayoutStore.getState().importLayout(desk, SHARED_PREVIEW_ID, 'init');
    useSharedPreviewStore.getState().setSharedLayoutPreview(desk, 'Desk', 'Ann', 'Abc123', 'view');
    editOpenPlan();
    const { result } = renderHook(() => useOpenPlan());
    for (const leave of [false, true]) {
      await act(async () => {
        const opening = result.current.openPlan(plan);
        await vi.waitFor(() =>
          expect(useSharedPreviewStore.getState().leaveQuestion).not.toBeNull()
        );
        useSharedPreviewStore.getState().leaveQuestion?.(leave);
        expect(await opening).toBe(leave);
      });
      expect(useLayoutStore.getState().layout.name).toBe(leave ? 'Workbench' : 'Desk');
    }
  });

  it('keeps an edit that lands while the plan waits for the library', async () => {
    useLayoutStore.getState().importLayout(desk, SHARED_PREVIEW_ID, 'init');
    useSharedPreviewStore.getState().setSharedLayoutPreview(desk, 'Desk', 'Ann', 'Abc123', 'view');
    const { result } = renderHook(() => useOpenPlan());
    await act(async () => {
      const work = queueLibraryWrite(async () => {
        await vi.waitFor(() => expect(importPlanLink).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 0));
        editOpenPlan();
      });
      expect(await result.current.openPlan(plan)).toBe(false);
      await work;
    });
    expect(useLayoutStore.getState().layout.name).toBe('Desk');
  });

  it('keeps the address of the reader own layout', async () => {
    vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, _layout, library) =>
      Promise.resolve(ok({ library } as SaveResult))
    );
    window.history.replaceState(null, '', '/l/Abc123def456/desk');
    const { result } = renderHook(() => useOpenPlan());
    await act(async () => {
      await result.current.openPlan(plan);
    });
    expect(window.location.pathname).toBe('/l/Abc123def456/desk');
  });

  it('adds one history entry for the preview, so Back goes to the layout from before', async () => {
    vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, _layout, library) =>
      Promise.resolve(ok({ library } as SaveResult))
    );
    window.history.replaceState(null, '', '/l/Abc123def456/desk');
    const push = vi.spyOn(window.history, 'pushState');
    onTestFinished(() => push.mockRestore());
    const hook = renderOpenPlan();
    expect(await openOnce(hook)).toBe(true);
    expect(await openOnce(hook, garagePlan)).toBe(true);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('says when some bins open as plain bins, and says nothing when all link', async () => {
    const { result } = renderHook(() => useOpenPlan());
    await act(async () => {
      await result.current.openPlan(plan);
    });
    const plainText = 'Some bins open as plain bins';
    const texts = () => useToastStore.getState().toasts.map((toast) => toast.message);
    expect(texts().some((text) => text.startsWith(plainText))).toBe(false);
    vi.mocked(importPlanLink).mockResolvedValue({ layout: planLayout, errors: [], unlinked: 2 });
    await act(async () => {
      await result.current.openPlan(plan);
    });
    expect(texts().some((text) => text.startsWith(plainText))).toBe(true);
  });

  it('offers the update when the plan needs a newer version of the app', async () => {
    vi.mocked(importPlanLink).mockResolvedValue({
      layout: null,
      errors: [],
      problem: 'newer-version',
      unlinked: 0,
    });
    const hook = renderOpenPlan();
    await act(async () => {
      expect(await hook().openPlan(plan)).toBe(false);
    });
    expect(useToastStore.getState().toasts).toMatchObject([
      {
        message: 'Ask AI needs a newer version of the app for this. Reload to update.',
        action: { label: 'Reload' },
      },
    ]);
  });

  it('keeps the open layout when its save fails', async () => {
    vi.mocked(saveLayoutWithMetadata).mockResolvedValue(err(storageQuotaExceeded()));
    const { result } = renderHook(() => useOpenPlan());
    let opened = true;
    await act(async () => {
      opened = await result.current.openPlan(plan);
    });
    expect(opened).toBe(false);
    expect(useLayoutStore.getState()).toMatchObject({
      activeLayoutId: 'desk',
      layout: { name: 'Desk' },
    });
    expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
    expect(useAskAiPrefs.getState().openedPlanOnce).toBe(false);
  });

  describe('over an open plan', () => {
    beforeEach(() => {
      vi.mocked(saveLayoutWithMetadata).mockImplementation((_id, _layout, library) =>
        Promise.resolve(ok({ library } as SaveResult))
      );
    });

    it('asks before it replaces an edited plan: Keep cancels, Replace opens', async () => {
      const hook = renderOpenPlan();
      expect(await openOnce(hook)).toBe(true);
      editOpenPlan();

      vi.mocked(importPlanLink).mockResolvedValue({ layout: garagePlan, errors: [], unlinked: 0 });
      let kept: Promise<boolean> = Promise.resolve(true);
      await act(async () => {
        kept = hook().openPlan(plan);
      });
      expect(screen.getByRole('dialog', { name: 'Replace the edited plan?' })).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
      });
      expect(await kept).toBe(false);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(useLayoutStore.getState()).toMatchObject({
        activeLayoutId: SHARED_PREVIEW_ID,
        layout: { name: 'Workbench', drawer: { width: 999 } },
      });
      expect(useSharedPreviewStore.getState().sharedPreview?.layout.name).toBe('Workbench');

      let replaced: Promise<boolean> = Promise.resolve(false);
      await act(async () => {
        replaced = hook().openPlan(plan);
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
      });
      expect(await replaced).toBe(true);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(useLayoutStore.getState().layout.name).toBe('Garage');
      expect(useSharedPreviewStore.getState().sharedPreview?.layout.name).toBe('Garage');
    });

    it('asks before it replaces a renamed plan', async () => {
      const hook = renderOpenPlan();
      expect(await openOnce(hook)).toBe(true);
      useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Bench' } }));

      vi.mocked(importPlanLink).mockResolvedValue({ layout: garagePlan, errors: [], unlinked: 0 });
      let kept: Promise<boolean> = Promise.resolve(true);
      await act(async () => {
        kept = hook().openPlan(plan);
      });
      expect(screen.getByRole('dialog', { name: 'Replace the edited plan?' })).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
      });
      expect(await kept).toBe(false);
      expect(useLayoutStore.getState().layout.name).toBe('Bench');
    });

    it('replaces an unedited plan at once', async () => {
      const hook = renderOpenPlan();
      expect(await openOnce(hook)).toBe(true);
      expect(await openOnce(hook, garagePlan)).toBe(true);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(useLayoutStore.getState().layout.name).toBe('Garage');
    });

    it('opens at once when no plan is open', async () => {
      const hook = renderOpenPlan();
      editOpenPlan();
      expect(await openOnce(hook)).toBe(true);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(useLayoutStore.getState().layout.name).toBe('Workbench');
    });
  });
});
