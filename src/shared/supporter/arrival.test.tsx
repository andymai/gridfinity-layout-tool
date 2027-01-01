import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { UserDock } from '@/shared/components/UserDock';
import { resetAllStores } from '@/test/testUtils';
import { forgetCheckout } from './checkout';
import type { Waiting } from './checkout';
// The lazy file of the sheet, loaded here so that no test waits for it.
import './components/SupporterSheet';
import { announceReturn } from './returnTab';
import { forgetSupporter, noteSupporter } from './supporterStore';
import { useSupporterSheet } from './useSupporterSheet';

const UNTIL = '2027-02-01T12:00:00.000Z';
const LATER = '2027-03-03T12:00:00.000Z';
const NUMBERS =
  'Enough for about 40 traces or 20 questions at the start, and about 7 traces or 4 questions more each day. Deep in Ask AI is included.';
const NO_NUMBERS = 'You can use it for AI traces and questions. Deep in Ask AI is included.';
const RUNS_UNTIL = /^Your AI Pass runs until Feb.1,.2027\.$/;
const WALL = 'Add your name to the supporters wall';
const USER = { userId: 'u1', provider: 'github', email: 'maker@example.com' } as const;

const server = {
  supporter: null as Record<string, unknown> | null,
  /** Null: the request fails. */
  wall: null as Record<string, unknown> | null,
};
const payments = vi.fn();
const fetchMock = vi.fn((input: string, init?: { method?: string }): Promise<Response> => {
  if (input === '/api/supporters/me') {
    return Promise.resolve(
      server.wall === null ? new Response('{}', { status: 500 }) : Response.json(server.wall)
    );
  }
  if (init?.method === 'POST') {
    payments();
    return Promise.resolve(Response.json({ url: 'https://checkout.stripe.com/c/pay/1' }));
  }
  return Promise.resolve(
    Response.json({
      products: [
        { id: 'pass7', days: 7, price: { amount: 700, currency: 'usd' } },
        { id: 'pass30', days: 30, price: { amount: 2100, currency: 'usd' } },
      ],
      start: { traces: 40, questions: 20 },
      aDay: { traces: 7, questions: 4 },
      supporter: server.supporter,
      supporterOnSale: true,
    })
  );
});

const goOn = vi.fn();
function Host({ waits }: { readonly waits?: Waiting }) {
  const home = useRef<HTMLDivElement>(null);
  const { sheet, open } = useSupporterSheet('designer', () => home.current);
  return (
    <>
      <div ref={home} data-testid="home" />
      <button onClick={() => open({ from: 'trace', waits, onSupporter: goOn })}>More AI</button>
      {sheet}
    </>
  );
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) =>
  act(async () => {
    button(name).focus();
    fireEvent.click(button(name));
    await vi.advanceTimersByTimeAsync(0);
  });
const dialog = (name: string) => screen.queryByRole('dialog', { name });
const thanks = () => dialog('Thank you!');
/** What a maker can read in the thanks. The choices keep their place behind them, out of sight. */
function read(): string {
  const copy = thanks()?.cloneNode(true) as HTMLElement | undefined;
  copy?.querySelectorAll('[inert], [role="status"]').forEach((hidden) => hidden.remove());
  return copy?.textContent ?? '';
}
const toasts = () => useToastStore.getState().toasts.map(({ message }) => message);

async function openSheet(waits?: Waiting): Promise<void> {
  render(<Host waits={waits} />);
  await press('More AI');
}
const pay = () => press(/^Get 30 days/);
async function arrive(supporter: Record<string, unknown> = { until: UNTIL }): Promise<void> {
  server.supporter = supporter;
  // As long as a sheet that closed needs to hear of it.
  await pass(15_000);
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-02T12:00:00Z') });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'open',
    vi.fn(() => null)
  );
  resetAllStores();
  forgetSupporter();
  useSessionStore.setState({ status: 'authenticated', user: USER });
  server.supporter = null;
  server.wall = null;
  vi.clearAllMocks();
});
afterEach(() => {
  forgetCheckout();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the AI Pass arrives while the sheet is open', () => {
  it('thanks in the sheet, says what the maker has, and shows no toast', async () => {
    await openSheet();
    await pay();
    await arrive();
    const sheet = within(thanks() as HTMLElement);
    expect(sheet.getByRole('heading', { name: 'Thank you!' })).toBeInTheDocument();
    expect(sheet.getByText(RUNS_UNTIL)).toBeInTheDocument();
    expect(read()).toContain(NUMBERS);
    expect(sheet.queryByText(/being/)).toBeNull();
    expect(sheet.queryByRole('radio')).toBeNull();
    expect(read()).not.toMatch(/credit|unlimited|subscription|token/i);
    expect(toasts()).toEqual([]);
    await pass(60 * 60_000);
    expect(thanks()).toBeInTheDocument();
  });

  it.each([
    ['trace', 'Your photo is being traced.'],
    ['question', 'Your question is being answered.'],
  ] as const)('starts the %s that waited at once, one time, and says so', async (waits, text) => {
    await openSheet(waits);
    await pay();
    expect(goOn).not.toHaveBeenCalled();
    await arrive();
    expect(goOn).toHaveBeenCalledTimes(1);
    expect(within(thanks() as HTMLElement).getByText(text)).toBeInTheDocument();
    await press('Done');
    await pass(60_000);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(goOn).toHaveBeenCalledTimes(1);
  });

  it('thanks and starts nothing after Cancel', async () => {
    await openSheet('question');
    await pay();
    await press('Cancel');
    await arrive();
    expect(read()).toContain(NUMBERS);
    expect(read()).not.toContain('being answered');
    await press('Done');
    expect(goOn).not.toHaveBeenCalled();
  });

  it('thanks in a sheet that opened again during the wait, and starts nothing', async () => {
    await openSheet('question');
    await pay();
    await press('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
    await press('More AI');
    await arrive();
    expect(read()).toMatch(/runs until/);
    expect(read()).not.toContain('being answered');
    expect(goOn).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });

  it('thanks and starts nothing when the maker paid in another tab', async () => {
    await openSheet('question');
    announceReturn('paid');
    await arrive();
    expect(read()).toContain(NUMBERS);
    expect(read()).not.toContain('being answered');
    expect(goOn).not.toHaveBeenCalled();
  });

  it('counts the payment of a Supporter who adds days', async () => {
    server.supporter = { until: UNTIL };
    noteSupporter({ supporter: server.supporter }, 'traces');
    await openSheet();
    expect(dialog('Add AI Pass days')).toBeInTheDocument();
    await pay();
    await arrive({ until: LATER });
    expect(read()).toMatch(/runs until Mar.3,.2027/);
    expect(read()).toContain(NUMBERS);
  });

  it.each([
    [
      'a member',
      { until: LATER, member: true, boughtUntil: UNTIL },
      'You have an AI Pass with your Ko-fi membership.',
    ],
    [
      'a Supporter by a small gift, whose AI Pass has no end',
      { until: '2027-12-31T12:00:00.000Z', noEnd: true },
      'You have an AI Pass.',
    ],
  ])('names no date and no amounts to %s', async (_who, supporter, line) => {
    server.supporter = supporter;
    await openSheet();
    const sheet = within(thanks() as HTMLElement);
    expect(sheet.getByText(line)).toBeInTheDocument();
    expect(sheet.getByText(NO_NUMBERS)).toBeInTheDocument();
    expect(read()).not.toMatch(/\d/);
  });

  it.each([
    ['of a pass that the account had before', { until: UNTIL }],
    ['of an allowance that is partly used', { until: UNTIL, allowance: { left: 3 } }],
  ])('names no amounts %s', async (_what, supporter) => {
    server.supporter = supporter;
    await openSheet();
    expect(read()).toMatch(/runs until Feb.1,.2027/);
    expect(read()).toContain(NO_NUMBERS);
    expect(read()).not.toContain('40');
  });

  it('moves the focus to Done, and tells a screen reader one time', async () => {
    await openSheet('question');
    await pay();
    const status = screen.getByRole('status');
    await arrive();
    expect(button('Done')).toHaveFocus();
    // The same region as before: a new one with its text in it is not read out.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(
      /^Thank you! Your AI Pass runs until Feb.1,.2027\. Enough for about 40 .* included\. Your question is being answered\.$/
    );
  });

  it.each([
    ['Done', () => press('Done')],
    ['X', () => press('Close')],
    ['Escape', () => act(async () => void fireEvent.keyDown(button('Done'), { key: 'Escape' }))],
  ])('closes with %s, gives the focus back, and pays for nothing again', async (_name, leave) => {
    await openSheet('trace');
    await pay();
    await arrive();
    fetchMock.mockClear();
    await leave();
    await pass(5 * 60_000);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('More AI')).toHaveFocus();
    expect(payments).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });

  it('starts at the choices when it opens again', async () => {
    await openSheet('trace');
    await pay();
    await arrive();
    await press('Done');
    await press('More AI');
    expect(dialog('Add AI Pass days')).toBeInTheDocument();
    expect(button(/^Get 30 days/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await pass(60_000);
    expect(thanks()).toBeNull();
    expect(goOn).toHaveBeenCalledTimes(1);
  });
});

describe('the way from the thanks to the supporters wall', () => {
  const link = () => screen.queryByRole('link', { name: WALL });

  it('opens the wall in a new tab for an account that can add a name', async () => {
    server.wall = { supporter: false, canJoin: true };
    await openSheet();
    await pay();
    await arrive();
    expect(link()).toHaveAttribute('href', '/supporters');
    expect(link()).toHaveAttribute('target', '_blank');
    expect(link()).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it.each([
    ['has a bin already', { supporter: true, name: 'Ann' }],
    ['can not join', { supporter: false }],
    ['is not known', null],
  ])('is not there for an account that %s', async (_why, wall) => {
    server.wall = wall;
    await openSheet();
    await pay();
    await arrive();
    expect(thanks()).toBeInTheDocument();
    expect(link()).toBeNull();
  });
});

describe('the AI Pass arrives after the sheet closed', () => {
  it('shows the toast and no sheet, and starts nothing', async () => {
    await openSheet('question');
    await pay();
    await press('Close');
    await arrive();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toasts()).toEqual([
      expect.stringMatching(/^Thank you! Your AI Pass runs until Feb.1,.2027\.$/),
    ]);
    expect(goOn).not.toHaveBeenCalled();
  });
});

describe('the AI Pass arrives in the sheet of the account menu', () => {
  it('thanks in the sheet, and gives the focus back to the row of the menu', async () => {
    noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
    render(<UserDock />);
    await press(/open account menu/i);
    await press('Get an AI Pass');
    await pay();
    await arrive();
    expect(read()).toContain(NUMBERS);
    expect(read()).not.toContain('being');
    expect(toasts()).toEqual([]);
    await press('Done');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Add AI Pass days')).toHaveFocus();
    await press('Add AI Pass days');
    expect(dialog('Add AI Pass days')).toBeInTheDocument();
  });
});
