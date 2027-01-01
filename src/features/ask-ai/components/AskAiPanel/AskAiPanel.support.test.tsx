import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { noteSupporter } from '@/shared/supporter';
import type { SupporterSheetProps } from '@/shared/supporter/components/SupporterSheet';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
import { AskAiPanel } from './AskAiPanel';

vi.mock('../../utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));
vi.mock('@/shared/supporter/components/SupporterSheet', () => ({
  SupporterSheet: ({ tool, from, onClose, onSupporter }: SupporterSheetProps) => (
    <div role="dialog" aria-label={`${tool} ${from}`}>
      <button onClick={onClose}>close</button>
      <button
        onClick={() => {
          noteSupporter(PAID, 'traces');
          onSupporter?.(true);
        }}
      >
        arrive
      </button>
    </div>
  ),
}));

const BACK_AT = '2100-01-01T00:00:00.000Z';
const QUICK = { share: 0, open: false, standardADay: 5, quickADay: 50, left: null };
const FOR_SALE = { supporter: null, supporterOnSale: true };
const PAID = { supporter: { until: '2999-01-01T00:00:00.000Z' } };
const SPENT = {
  supporter: { ...PAID.supporter, allowance: { usedPercent: 99, left: 0, moreAt: BACK_AT } },
};
const posts: Record<string, unknown>[] = [];
let answers: Response[] = [];
let status: Record<string, unknown> = {};

const refusal = (code: string, body: object, httpStatus = 429): Response =>
  new Response(JSON.stringify({ code, backAt: BACK_AT, ...body }), { status: httpStatus });
const answer = (text: string): Response =>
  new Response(
    `event: message\ndata: ${JSON.stringify({ content: [{ type: 'text', text }] })}\n\n` +
      `event: text\ndata: ${JSON.stringify({ text })}\n\n` +
      `event: done\ndata: ${JSON.stringify({
        turn: { question: 'Q?', page: 'app/layout', locale: 'en', signature: 'a'.repeat(64) },
      })}\n\n`,
    { headers: { 'content-type': 'text/event-stream' } }
  );

const show = (variant: 'docked' | 'sheet' = 'docked') =>
  render(<AskAiPanel variant={variant} mode="layout" onClose={() => undefined} />);
const panel = () => screen.getByRole('region', { name: 'Ask AI' });
const ask = () => act(() => chatSession().ask('How wide is it?', 'app/layout'));
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string): void => void fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  sessionStorage.clear();
  posts.length = 0;
  answers = [];
  status = { enabled: true, resting: false, quick: QUICK, ...FOR_SALE };
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return Promise.resolve(new Response(JSON.stringify(status)));
      posts.push(JSON.parse(init.body as string) as Record<string, unknown>);
      return Promise.resolve(answers.shift() ?? new Response('{}', { status: 500 }));
    })
  );
  act(() => chatSession().newChat());
  useAskAiStore.setState({
    draft: '',
    outgoing: null,
    resting: false,
    rest: null,
    quick: QUICK,
    credits: null,
    allowanceRestsUntil: null,
  });
  useAskAiPrefs.setState({ picked: null, effort: null, quickFreeUntil: null });
  noteSupporter(FOR_SALE, 'questions');
});

describe('Supporter time in the panel', () => {
  it('shows Deep to everyone, and picks it for the chat when the time arrives', async () => {
    useAskAiStore.setState({ quick: { ...QUICK, open: true } });
    show();
    press('Effort: Medium');
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(screen.getByRole('dialog', { name: 'Effort' })).toHaveTextContent(
      'For big changes and the hardest questions. Deep comes with an AI Pass.'
    );
    press('Get an AI Pass');
    status = { ...status, ...PAID };
    fireEvent.click(await screen.findByRole('button', { name: 'arrive' }));
    press('close');
    expect(await screen.findByRole('button', { name: 'Effort: Deep' })).toHaveFocus();
    expect(posts).toHaveLength(0);
  });

  it('asks a question on Deep again on Deep', async () => {
    noteSupporter(PAID, 'questions');
    useAskAiPrefs.setState({ effort: { on: 'deep' } });
    show();
    const over = refusal('SUPPORTERS_ONLY', { supporter: null }, 402);
    answers = [over, answer('It is 6 wide.')];
    await ask();
    await screen.findByRole('dialog', { name: 'layout deep' });
    press('close');
    fireEvent.click(screen.getAllByRole('button', { name: 'Get an AI Pass' })[0]);
    status = { ...status, ...PAID };
    fireEvent.click(await screen.findByRole('button', { name: 'arrive' }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({ level: 'deep' });
  });

  it('asks a refused question on Deep again without Deep on Retry', async () => {
    noteSupporter(PAID, 'questions');
    useAskAiPrefs.setState({ effort: { on: 'deep' } });
    show();
    answers = [refusal('SUPPORTERS_ONLY', { supporter: null }, 402), answer('It is 6 wide.')];
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'close' }));
    press('Retry');
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({ level: 'standard' });
  });

  it('leaves the work of a Supporter in view when their allowance runs out, with both ways to go on', async () => {
    noteSupporter(PAID, 'questions');
    show();
    answers = [refusal('ALLOWANCE_USED', SPENT)];
    await ask();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('Add AI Pass days')).toBeInTheDocument();
    expect(button('Retry')).toBeInTheDocument();
  });

  // The session stays resting until a reload, so the tests with its refusal run last.
  it('opens the sheet for a refused question, and asks it again when the time arrives', async () => {
    show();
    answers = [refusal('DAILY_LIMIT', { supporter: null }), answer('It is 6 wide.')];
    await ask();
    await screen.findByRole('dialog', { name: 'layout question' });
    expect(posts).toHaveLength(1);
    status = { ...status, ...PAID };
    press('arrive');
    // The answer comes behind the sheet, which thanks the maker until they close it.
    expect(await screen.findByText('It is 6 wide.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    press('close');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(posts).toHaveLength(2);
    expect(posts[1]).toMatchObject({ question: 'How wide is it?' });
  });

  it('raises no keyboard on a phone when the time arrives', async () => {
    show('sheet');
    answers = [refusal('DAILY_LIMIT', { supporter: null }), answer('It is 6 wide.')];
    await ask();
    await screen.findByRole('dialog', { name: 'layout question' });
    status = { ...status, ...PAID };
    press('arrive');
    expect(await screen.findByText('It is 6 wide.')).toBeInTheDocument();
    press('close');
    expect(panel()).toHaveFocus();
  });

  it('keeps the way to it where the question field was, in place of Ko-fi', async () => {
    show();
    answers = [refusal('DAILY_LIMIT', { supporter: null })];
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'close' }));
    expect(screen.queryByText('Supporters pay for the free questions.')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Support on Ko-fi' })).not.toBeInTheDocument();
    press('Get an AI Pass');
    expect(await screen.findByRole('dialog', { name: 'layout question' })).toBeInTheDocument();
    // The button that opened the sheet goes away with the rest.
    press('arrive');
    press('close');
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('opens nothing by itself for a chat that shows again after its refusal', async () => {
    answers = [refusal('DAILY_LIMIT', { supporter: null })];
    await ask();
    show();
    await act(async () => undefined);
    expect(button('Get an AI Pass')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['the server sells credits', {}, {}],
    ['nothing is on sale', { supporter: null, supporterOnSale: false }, { supporter: null }],
  ])('shows none of it while %s', async (_name, now, refused) => {
    resetAllStores();
    noteSupporter(now, 'questions');
    show();
    answers = [refusal('DAILY_LIMIT', refused)];
    await ask();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('Get an AI Pass')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Support on Ko-fi' })).toBeInTheDocument();
  });
});
