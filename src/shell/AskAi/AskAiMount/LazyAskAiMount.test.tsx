import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLabsStore } from '@/core/store/labs';
import {
  checkAskAiAvailability,
  resetAskAiAvailability,
  useAskAiStore,
} from '@/features/ask-ai/store/askAiStore';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { resetAllStores } from '@/test/testUtils';
import { LazyAskAiMount } from './LazyAskAiMount';

const link = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('@/shared/changes/changeLinkFragment', () => ({
  changeLinkFromURL: () => link.value,
  settleChangeLink: () => {
    link.value = null;
  },
}));

const loads = vi.hoisted(() => ({ mount: 0, changesDialog: 0, mountThrows: false }));
vi.mock('./AskAiMount', () => {
  loads.mount += 1;
  return {
    AskAiMount: ({ mode, variant }: { readonly mode: string; readonly variant: string }) => {
      if (loads.mountThrows) throw new Error('mount failed');
      return <div data-testid="mount" data-mode={mode} data-variant={variant} />;
    },
  };
});
vi.mock('@/features/ask-ai/components/AskAiChangesLink', () => {
  loads.changesDialog += 1;
  return { AskAiChangesLink: () => null };
});

beforeEach(() => {
  resetAllStores();
  link.value = null;
  loads.mountThrows = false;
  useAskAiStore.setState({ available: false, open: false });
  useProposalReviewStore.setState({ review: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LazyAskAiMount', () => {
  it('renders nothing and loads no Ask AI code while Ask AI is off', async () => {
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await act(async () => {});
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
    expect(loads.mount).toBe(0);
    expect(loads.changesDialog).toBe(0);
  });

  it('loads the mount when the server turns Ask AI on', async () => {
    render(<LazyAskAiMount variant="desktop" mode="designer" />);
    act(() => useAskAiStore.setState({ available: true }));
    const mount = await screen.findByTestId('mount');
    expect(mount).toHaveAttribute('data-mode', 'designer');
    expect(mount).toHaveAttribute('data-variant', 'desktop');
  });

  it('loads the mount and the changes dialog for a #changes= link while Ask AI is off', async () => {
    link.value = 'encoded';
    render(<LazyAskAiMount variant="phone" mode="layout" />);
    expect(await screen.findByTestId('mount')).toHaveAttribute('data-variant', 'phone');
    expect(loads.changesDialog).toBe(1);
  });

  it('loads the mount when the maker reviews a proposal while Ask AI is off', async () => {
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await act(async () => {});
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
    act(() =>
      useProposalReviewStore.getState().startReview({
        kind: 'layout' as const,
        changeSet: { v: 1, layoutId: 'desk', baseRev: '0', summary: 'Add a bin', ops: [] },
        onApplied: () => undefined,
      })
    );
    expect(await screen.findByTestId('mount')).toBeInTheDocument();
    act(() => useProposalReviewStore.getState().endReview());
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
  });

  it('shows the panel error with a retry when the mount fails under a #changes= link', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    link.value = 'encoded';
    loads.mountThrows = true;
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask AI changes');
  });

  it('hides a failed mount while Ask AI is closed, and shows the panel error once it opens', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loads.mountThrows = true;
    useAskAiStore.setState({ available: true });
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await act(async () => {});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask AI');
    act(() => useAskAiStore.getState().setOpen(false));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['phone', 'tablet'] as const)(
    'pins a failed mount to the bottom of the screen on a %s, with a Close',
    async (variant) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      loads.mountThrows = true;
      useAskAiStore.setState({ available: true });
      render(<LazyAskAiMount variant={variant} mode="layout" />);
      act(() => useAskAiStore.getState().setOpen(true));
      const alert = await screen.findByRole('alert');
      expect(alert.parentElement).toHaveClass('fixed', 'bottom-0');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(useAskAiStore.getState().open).toBe(false);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    }
  );

  it('tries the mount again for a new review after the maker closed a failed one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const review = () => ({
      kind: 'layout' as const,
      changeSet: { v: 1 as const, layoutId: 'desk', baseRev: '0', summary: 'Add a bin', ops: [] },
      onApplied: () => undefined,
    });
    loads.mountThrows = true;
    render(<LazyAskAiMount variant="phone" mode="layout" />);
    act(() => useProposalReviewStore.getState().startReview(review()));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(useProposalReviewStore.getState().review).toBeNull();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    loads.mountThrows = false;
    act(() => useProposalReviewStore.getState().startReview(review()));
    expect(await screen.findByTestId('mount')).toBeInTheDocument();
  });

  it('settles a failed #changes= link on Close, so a remount does not offer it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    link.value = 'encoded';
    loads.mountThrows = true;
    const { unmount } = render(<LazyAskAiMount variant="phone" mode="layout" />);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await act(async () => {});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(link.value).toBeNull();
  });

  it('keeps a failed mount in the dock on a desktop', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loads.mountThrows = true;
    useAskAiStore.setState({ available: true });
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    const alert = await screen.findByRole('alert');
    expect(alert.parentElement).not.toHaveClass('fixed');
  });

  it('keeps the mount mounted after a Retry that loads it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loads.mountThrows = true;
    useAskAiStore.setState({ available: true });
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByRole('alert');
    loads.mountThrows = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    const mount = await screen.findByTestId('mount');
    act(() => useAskAiStore.getState().setOpen(false));
    act(() => useAskAiStore.getState().setOpen(true));
    expect(screen.getByTestId('mount')).toBe(mount);
  });

  it('keeps a loaded mount mounted as Ask AI opens and closes', async () => {
    useAskAiStore.setState({ available: true });
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    const mount = await screen.findByTestId('mount');
    act(() => useAskAiStore.getState().setOpen(true));
    act(() => useAskAiStore.getState().setOpen(false));
    expect(screen.getByTestId('mount')).toBe(mount);
  });
});

describe('LazyAskAiMount behind the Labs flag', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    resetAskAiAvailability();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    resetAskAiAvailability();
    vi.unstubAllGlobals();
  });

  async function serverDoor(enabled: boolean): Promise<void> {
    fetchMock.mockResolvedValue(Response.json({ enabled, resting: false }));
    await act(() => checkAskAiAvailability());
  }

  it('loads no dock while the Labs flag is off, with the door open', async () => {
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await serverDoor(true);
    await act(async () => {});
    expect(useAskAiStore.getState().available).toBe(false);
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
  });

  it('loads the dock with the door open and the Labs flag on', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await serverDoor(true);
    expect(await screen.findByTestId('mount')).toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(true));
    expect(useAskAiStore.getState().open).toBe(true);
  });

  it('loads no dock with the Labs flag on while the door is closed', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await serverDoor(false);
    await act(async () => {});
    expect(useAskAiStore.getState().available).toBe(false);
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
  });

  it('removes the dock when the Labs flag goes off', async () => {
    useLabsStore.getState().enableFeature('ask_ai');
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await serverDoor(true);
    await screen.findByTestId('mount');
    act(() => useAskAiStore.getState().setOpen(true));
    act(() => void useLabsStore.getState().disableFeature('ask_ai'));
    expect(useAskAiStore.getState().open).toBe(false);
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
  });

  it('opens a #changes= link with the Labs flag off, and keeps Ask AI closed', async () => {
    link.value = 'encoded';
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await serverDoor(true);
    expect(await screen.findByTestId('mount')).toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(true));
    expect(useAskAiStore.getState().open).toBe(false);
  });
});
