import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Exchange } from '@/agent/client/session';
import type { AskAiCostLine as CostLine } from './AskAiCostLine';
import { trackEvent } from '@/shared/analytics/posthog';

vi.mock('@/shared/analytics/posthog', () => ({ trackEvent: vi.fn() }));

const LINE = 'One person builds this tool.';

const exchange = (
  id: number,
  askedToday: number | undefined,
  extra: Partial<Exchange> = {}
): Exchange => ({
  id,
  question: 'Which magnets fit?',
  page: 'app/designer',
  text: 'Six by two.',
  thinking: '',
  steps: [],
  plans: {},
  status: 'done',
  request: null,
  personal: false,
  notice: null,
  applied: false,
  traceId: null,
  feedback: null,
  stored: true,
  ...(askedToday === undefined ? {} : { askedToday }),
  ...extra,
});

const supporterFetch = (supporter: boolean): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ supporter }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

async function load(signedIn = false): Promise<typeof CostLine> {
  vi.resetModules();
  const { useSessionStore } = await import('@/core/sync/session/useSession');
  useSessionStore.setState(
    signedIn
      ? {
          status: 'authenticated',
          user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
        }
      : { status: 'anonymous', user: null }
  );
  return (await import('./AskAiCostLine')).AskAiCostLine;
}

const shownEvents = (): unknown[] =>
  vi.mocked(trackEvent).mock.calls.filter(([event]) => event === 'ask_ai_support_shown');

const settle = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(trackEvent).mockClear();
});

describe('AskAiCostLine', () => {
  it('follows the whole answer to the third question of the day and links to Ko-fi', async () => {
    const fetchMock = supporterFetch(false);
    const AskAiCostLine = await load(true);
    render(<AskAiCostLine exchange={exchange(3, 3)} />);
    const link = await screen.findByRole('link', { name: 'Support on Ko-fi' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(link.parentElement).toHaveTextContent(
      'One person builds this tool. Ask AI runs on a fixed monthly budget that supporters on Ko-fi pay for.'
    );
    expect(link).toHaveAttribute('target', '_blank');
    fireEvent.click(link);
    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'ask_ai_cost_line' });
  });

  it('waits for the answer to end, and skips an earlier question, an uncounted one and a failed one', async () => {
    const fetchMock = supporterFetch(false);
    const AskAiCostLine = await load();
    const { rerender } = render(<AskAiCostLine exchange={exchange(2, 2)} />);
    rerender(<AskAiCostLine exchange={exchange(3, undefined)} />);
    rerender(<AskAiCostLine exchange={exchange(4, 3, { status: 'error' })} />);
    rerender(<AskAiCostLine exchange={exchange(5, 3, { status: 'streaming' })} />);
    await settle();
    expect(screen.queryByText(LINE, { exact: false })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    rerender(<AskAiCostLine exchange={exchange(5, 3)} />);
    expect(await screen.findByText(LINE, { exact: false })).toBeInTheDocument();
  });

  it('shows once a week, and keeps the line through a remount', async () => {
    supporterFetch(false);
    const AskAiCostLine = await load();
    const first = render(<AskAiCostLine exchange={exchange(3, 3)} />);
    await screen.findByText(LINE, { exact: false });
    first.unmount();

    render(
      <>
        <AskAiCostLine exchange={exchange(3, 3)} />
        <AskAiCostLine exchange={exchange(4, 4)} />
      </>
    );
    await settle();
    expect(screen.getAllByText(LINE, { exact: false })).toHaveLength(1);
    expect(shownEvents()).toEqual([['ask_ai_support_shown', { source: 'ask_ai_cost_line' }]]);
  });

  it('thanks a maker after an applied change, on any question of the day', async () => {
    supporterFetch(false);
    const AskAiCostLine = await load();
    render(<AskAiCostLine exchange={exchange(1, 1, { applied: true, appliedHere: true })} />);
    const link = await screen.findByRole('link', { name: 'Support on Ko-fi' });
    expect(link.parentElement).toHaveTextContent(
      'Glad that worked. One person builds this tool, and supporters on Ko-fi pay for Ask AI.'
    );
    expect(link.parentElement).not.toHaveTextContent('fixed monthly budget');
    expect(shownEvents()).toEqual([['ask_ai_support_shown', { source: 'ask_ai_apply_thanks' }]]);
    fireEvent.click(link);
    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'ask_ai_apply_thanks' });
  });

  it('shares the week with the cost line', async () => {
    supporterFetch(false);
    const AskAiCostLine = await load();
    render(
      <>
        <AskAiCostLine exchange={exchange(1, 3)} />
        <AskAiCostLine exchange={exchange(2, 4, { applied: true, appliedHere: true })} />
      </>
    );
    await screen.findByText(LINE, { exact: false });
    await settle();
    expect(screen.getAllByRole('link', { name: 'Support on Ko-fi' })).toHaveLength(1);
    expect(screen.queryByText('Glad that worked.', { exact: false })).toBeNull();
  });

  it('asks the server nothing for a signed-out maker, and shows the line', async () => {
    const fetchMock = supporterFetch(true);
    const AskAiCostLine = await load();
    render(<AskAiCostLine exchange={exchange(3, 3)} />);
    expect(await screen.findByText(LINE, { exact: false })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits while the sign-in loads, and then asks a supporter nothing', async () => {
    const fetchMock = supporterFetch(true);
    const AskAiCostLine = await load();
    const { useSessionStore } = await import('@/core/sync/session/useSession');
    useSessionStore.setState({ status: 'unknown', user: null });
    render(<AskAiCostLine exchange={exchange(3, 3)} />);
    await settle();
    expect(localStorage.getItem('gridfinity-kofi-ask-v1')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => {
      useSessionStore.setState({
        status: 'authenticated',
        user: { userId: 'u1', provider: 'github', email: 'maker@example.com' },
      });
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await settle();
    expect(screen.queryByText(LINE, { exact: false })).toBeNull();
  });

  it('shows nothing to a signed-in supporter', async () => {
    const fetchMock = supporterFetch(true);
    const AskAiCostLine = await load(true);
    render(<AskAiCostLine exchange={exchange(3, 3)} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await settle();
    expect(screen.queryByText(LINE, { exact: false })).toBeNull();
    expect(shownEvents()).toEqual([]);
  });
});
