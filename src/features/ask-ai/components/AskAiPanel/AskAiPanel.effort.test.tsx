import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import type { AskAiAdapter } from '../../adapter';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
import { AskAiPanel } from './AskAiPanel';

// The title of a chat is one more request, and these tests count the requests.
vi.mock('../../utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));

const BACK_AT = '2100-01-01T00:00:00.000Z';
const QUICK = { share: 100, open: true, standardADay: 15 };
const posts: Record<string, unknown>[] = [];
let answers: Response[] = [];
let status: Record<string, unknown> = {};

const answer = (level: unknown, text: string): Response =>
  new Response(
    [
      ['start', { traceId: '00000000-0000-4000-8000-000000000001', level }],
      ['message', { content: [{ type: 'text', text }] }],
      ['text', { text }],
      [
        'done',
        {
          level,
          turn: { question: 'Q?', page: 'app/layout', locale: 'en', signature: 'a'.repeat(64) },
        },
      ],
    ]
      .map(([event, data]) => `event: ${event as string}\ndata: ${JSON.stringify(data)}\n\n`)
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } }
  );

function show(adapter?: Partial<AskAiAdapter>) {
  return render(
    <AskAiPanel
      variant="docked"
      mode="layout"
      adapter={adapter as AskAiAdapter | undefined}
      onClose={() => undefined}
    />
  );
}
const ask = () => act(() => chatSession().ask('How wide is it?', 'app/layout'));
const effort = (name: string) => screen.queryByRole('button', { name: `Effort: ${name}` });
const USED_UP = 'Standard is used up for today. Quick still answers.';

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  sessionStorage.clear();
  posts.length = 0;
  answers = [];
  status = { enabled: true, resting: false, quick: QUICK };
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
  });
  useAskAiPrefs.setState({ picked: null, effort: null });
});

describe('the effort in the panel', () => {
  it('shows no menu while the server has no levels, and sends none', async () => {
    useAskAiStore.setState({ quick: null });
    show();
    expect(effort('Quick')).not.toBeInTheDocument();
    expect(effort('Standard')).not.toBeInTheDocument();
    answers = [answer(undefined, 'It is 6 wide.')];
    await ask();
    expect(posts[0]).not.toHaveProperty('level');
  });

  it('asks on the level that the menu shows, and on Standard after Standard took over', async () => {
    show();
    expect(effort('Quick')).toBeInTheDocument();
    answers = [answer({ on: 'standard', stepUp: 'refused' }, 'It is 6 wide.')];
    await ask();
    expect(posts[0]).toMatchObject({ level: 'quick' });
    expect(effort('Standard')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'This one needed more effort.' }));
    expect(screen.getByRole('radio', { name: 'Standard' })).toHaveFocus();
    // One answer does not change what the reader starts on.
    expect(useAskAiPrefs.getState().picked).toBeNull();
  });

  it('shows the level of the cutout editor before the question goes', () => {
    const situation = {};
    let place = 'app/designer/cutouts';
    let tell = (): void => undefined;
    show({
      place: () => place,
      situation: {
        get: () => situation,
        subscribe: (changed: () => void) => {
          tell = changed;
          return () => undefined;
        },
      },
    } as unknown as Partial<AskAiAdapter>);
    expect(effort('Standard')).toBeInTheDocument();
    place = 'app/designer';
    act(() => tell());
    expect(effort('Quick')).toBeInTheDocument();
  });

  it('goes on with Quick when Standard is used up, and says so', async () => {
    useAskAiStore.setState({
      resting: true,
      rest: { own: false, limit: null, backAt: Date.parse(BACK_AT) },
    });
    useAskAiPrefs.setState({ picked: 'standard' });
    status = { enabled: true, resting: true, backAt: BACK_AT, quick: QUICK };
    show();
    expect(screen.getByText(USED_UP)).toBeInTheDocument();
    expect(effort('Quick')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your question' })).toBeEnabled();
    answers = [answer({ on: 'quick' }, 'It is 6 wide.')];
    await ask();
    expect(screen.queryByRole('button', { name: 'Try with more effort' })).not.toBeInTheDocument();
  });

  it('asks again on Standard, and keeps the first answer when Standard has no room', async () => {
    show();
    answers = [answer({ on: 'quick' }, 'It is 6 wide.')];
    await ask();
    status = { enabled: true, resting: true, backAt: BACK_AT, quick: QUICK };
    answers = [new Response(JSON.stringify({ code: 'RESTING', backAt: BACK_AT }), { status: 503 })];
    fireEvent.click(screen.getByRole('button', { name: 'Try with more effort' }));
    expect(await screen.findByText(USED_UP)).toBeInTheDocument();
    expect(posts[1]).toMatchObject({ level: 'standard', stepUp: true });
    expect(screen.getByText('It is 6 wide.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try with more effort' })).not.toBeInTheDocument();
  });

  it('says why a try with more effort failed, and keeps the first answer', async () => {
    show();
    answers = [answer({ on: 'quick' }, 'It is 6 wide.')];
    await ask();
    answers = [new Response('{}', { status: 500 })];
    fireEvent.click(screen.getByRole('button', { name: 'Try with more effort' }));
    await waitFor(() => expect(screen.getByRole('alert')).not.toBeEmptyDOMElement());
    expect(screen.getByText('It is 6 wide.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try with more effort' })).toBeInTheDocument();
  });

  describe('with credits', () => {
    const credits = (left: number) => ({ onSale: true, left, open: true });
    const usedUpWith = (left: number) => {
      status = {
        enabled: true,
        resting: true,
        backAt: BACK_AT,
        quick: QUICK,
        credits: credits(left),
      };
      useAskAiStore.setState({
        resting: true,
        rest: { own: false, limit: null, backAt: Date.parse(BACK_AT) },
        credits: credits(left),
      });
      useAskAiPrefs.setState({ picked: 'standard' });
    };

    it('says the price first, sends it with the question, and reads the balance after the answer', async () => {
      usedUpWith(2);
      show();
      expect(screen.getByText('This question uses 1 credit. You have 2 left.')).toBeInTheDocument();
      expect(effort('Standard')).toBeInTheDocument();
      answers = [answer({ on: 'standard' }, 'It is 6 wide.')];
      status.credits = credits(1);
      await ask();
      expect(posts[0]).toMatchObject({ level: 'standard', credits: 1 });
      expect(
        await screen.findByText('This question uses 1 credit. You have 1 left.')
      ).toBeInTheDocument();
    });

    it('keeps a question from beside the work in the field when it costs credits', async () => {
      usedUpWith(2);
      show();
      await act(async () => {
        useAskAiStore.setState({ available: true });
        useAskAiStore.getState().send({ text: 'Scoop: larger?', part: null }, 'part');
        await Promise.resolve();
      });
      expect(posts).toEqual([]);
      expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('Scoop: larger?');
    });

    it('leads from the line above the field to the offer, and reads the status again', async () => {
      usedUpWith(0);
      show();
      const reads = vi.mocked(fetch).mock.calls.length;
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Get credits' }));
        await Promise.resolve();
      });
      expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeInTheDocument();
      expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(reads);
    });

    it('shows the offer again after the sign-in page', () => {
      useAskAiStore.setState({
        credits: credits(0),
        creditsReturn: { from: 'signIn', had: 0, deep: true },
      });
      show();
      expect(screen.getByRole('radio', { name: 'Deep' })).toBeChecked();
      expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeInTheDocument();
    });

    // The session stays resting until a reload, so this test runs last.
    it('goes on for credits after the server refused a free question', async () => {
      useAskAiStore.setState({ credits: credits(5) });
      show();
      status = { ...status, resting: true, backAt: BACK_AT, credits: credits(5) };
      status.quick = { ...QUICK, open: false };
      answers = [
        new Response(JSON.stringify({ code: 'RESTING', backAt: BACK_AT }), { status: 503 }),
      ];
      await ask();
      expect(
        await screen.findByText('This question uses 1 credit. You have 5 left.')
      ).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'Your question' })).toBeEnabled();
    });
  });
});
