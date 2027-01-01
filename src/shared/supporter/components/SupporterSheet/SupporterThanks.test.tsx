import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/core/sync/session/useSession';
import type * as Posthog from '@/shared/analytics/posthog';
import { trackEvent } from '@/shared/analytics/posthog';
import { resetAllStores } from '@/test/testUtils';
import { SupporterThanks } from './SupporterThanks';

vi.mock('@/shared/analytics/posthog', async (original) => ({
  ...(await original<typeof Posthog>()),
  trackEvent: vi.fn(),
}));

const WALL = 'Add your name to the supporters wall';
const onClose = vi.fn();
const fetchMock = vi.fn<(url: string) => Promise<Response>>();

const show = (backTo: 'trace' | 'question' | null = null) =>
  act(async () => {
    render(
      <SupporterThanks title="Thank you!" runs="It runs." backTo={backTo} onClose={onClose} />
    );
    await Promise.resolve();
  });

beforeEach(() => {
  resetAllStores();
  useSessionStore.setState({
    status: 'authenticated',
    user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
  });
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('SupporterThanks', () => {
  it.each([
    [null, 'Done'],
    ['trace', 'Back to your photo'],
    ['question', 'Back to your question'],
  ] as const)('says what the maker has, and closes (%s)', async (backTo, label) => {
    fetchMock.mockResolvedValue(Response.json({ supporter: false }));
    await show(backTo);
    expect(screen.getByRole('heading', { name: 'Thank you!' })).toBeInTheDocument();
    expect(screen.getByText('It runs.')).toBeInTheDocument();
    expect(
      screen.getByText('You can use it for AI traces and questions. Deep in Ask AI is included.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the picture at once, and fades in only the text and the button', async () => {
    fetchMock.mockResolvedValue(Response.json({ supporter: false }));
    await show();
    const scene = document.querySelector('svg.thanks-scene');
    expect(scene).not.toBeNull();
    const fades = '[class*="animate-fade-in-up"]';
    expect(scene?.closest(fades)).toBeNull();
    expect(screen.getByRole('heading').closest(fades)).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Done' }).closest(fades)).not.toBeNull();
  });

  it('links to the wall when the server says that the account can join', async () => {
    fetchMock.mockResolvedValue(Response.json({ supporter: false, canJoin: true }));
    await show();
    expect(await screen.findByRole('link', { name: WALL })).toHaveAttribute('href', '/supporters');
    fireEvent.click(screen.getByRole('link', { name: WALL }));
    expect(trackEvent).toHaveBeenCalledExactlyOnceWith('supporters_page_opened', {
      source: 'supporter_sheet',
    });
  });
});
