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
const onDone = vi.fn();
const fetchMock = vi.fn<(url: string) => Promise<Response>>();

const show = () =>
  act(async () => {
    render(<SupporterThanks title="Thank you!" lines={['It runs.', 'Use it.']} onDone={onDone} />);
    await Promise.resolve();
  });
const link = () => screen.queryByRole('link', { name: WALL });

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('SupporterThanks', () => {
  it('shows each line under the heading, and Done closes it', async () => {
    fetchMock.mockResolvedValue(Response.json({ supporter: false }));
    await show();
    expect(screen.getByRole('heading', { name: 'Thank you!' })).toBeInTheDocument();
    expect(screen.getByText('It runs.')).toBeInTheDocument();
    expect(screen.getByText('Use it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledTimes(1);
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

  it.each([
    ['a request that fails', () => Promise.reject(new TypeError('offline'))],
    ['an answer that is no JSON', () => Promise.resolve(new Response('<html>'))],
    ['a bin that is there already', () => Promise.resolve(Response.json({ supporter: true }))],
  ])('shows no link after %s', async (_what, answer) => {
    fetchMock.mockImplementation(answer);
    await show();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(() => new Promise((done) => setTimeout(done, 0)));
    expect(link()).toBeNull();
  });

  it('signs nobody out when the session ended', async () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
    });
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    await show();
    await act(() => new Promise((done) => setTimeout(done, 0)));
    expect(link()).toBeNull();
    expect(useSessionStore.getState().status).toBe('authenticated');
  });
});
