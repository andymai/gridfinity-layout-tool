import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { resetAllStores } from '@/test/testUtils';
import { LazyAskAiMount } from './LazyAskAiMount';

const link = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('@/shared/changes/changeLinkFragment', () => ({
  changeLinkFromURL: () => link.value,
}));

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('./AskAiMount', () => {
  loads.count += 1;
  return {
    AskAiMount: ({ mode, variant }: { readonly mode: string; readonly variant: string }) => (
      <div data-testid="mount" data-mode={mode} data-variant={variant} />
    ),
  };
});

beforeEach(() => {
  resetAllStores();
  link.value = null;
  useAskAiStore.setState({ available: false, open: false });
});

describe('LazyAskAiMount', () => {
  it('renders nothing and loads no mount code while Ask AI is off', async () => {
    render(<LazyAskAiMount variant="desktop" mode="layout" />);
    await act(async () => {});
    expect(screen.queryByTestId('mount')).not.toBeInTheDocument();
    expect(loads.count).toBe(0);
  });

  it('loads the mount when the server turns Ask AI on', async () => {
    render(<LazyAskAiMount variant="desktop" mode="designer" />);
    act(() => useAskAiStore.setState({ available: true }));
    const mount = await screen.findByTestId('mount');
    expect(mount).toHaveAttribute('data-mode', 'designer');
    expect(mount).toHaveAttribute('data-variant', 'desktop');
  });

  it('loads the mount for a #changes= link while Ask AI is off', async () => {
    link.value = 'encoded';
    render(<LazyAskAiMount variant="phone" mode="layout" />);
    expect(await screen.findByTestId('mount')).toHaveAttribute('data-variant', 'phone');
  });
});
