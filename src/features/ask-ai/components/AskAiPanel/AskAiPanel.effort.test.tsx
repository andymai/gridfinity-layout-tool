import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import type { AskAiAdapter } from '../../adapter';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { refreshAskAiStatus, useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
import { AskAiPanel } from './AskAiPanel';

// The title of a chat is one more request, and these tests count the requests.
vi.mock('../../utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));

const BACK_AT = '2100-01-01T00:00:00.000Z';
const QUICK = { share: 100, open: true, standardADay: 15, quickADay: 50, left: null };
const posts: Record<string, unknown>[] = [];
let answers: Response[] = [];
let status: Record<string, unknown> = {};

const answer = (level: unknown, text: string, left?: Record<string, unknown>): Response =>
  new Response(
    [
      ['start', { traceId: '00000000-0000-4000-8000-000000000001', level, left }],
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
const USED_UP =
  /^The free questions on Standard are used up for everyone\. .* Quick still answers\.$/;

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
  useAskAiPrefs.setState({ picked: null, effort: null, quickFreeUntil: null });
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

  describe('the last free questions', () => {
    it('keeps the question field and Stop until the very last free answer ends', async () => {
      const own = { own: true, limit: 15, backAt: Date.parse(BACK_AT) };
      const left = { standard: 0, quick: 1, until: Date.parse(BACK_AT) };
      useAskAiStore.setState({ resting: true, rest: own, quick: { ...QUICK, left } });
      show();
      // The server counts the question before it answers, so each status from now on names no free one.
      const none = { standard: 0, quick: 0, until: BACK_AT };
      status = { enabled: true, resting: false, limited: true, limit: 65, backAt: BACK_AT };
      status.quick = { ...QUICK, open: false, left: none };
      let send = (_text: string): void => undefined;
      let end = (): void => undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          send = (text) => controller.enqueue(new TextEncoder().encode(text));
          end = () => controller.close();
        },
      });
      answers = [new Response(body, { headers: { 'content-type': 'text/event-stream' } })];
      const whole = await answer({ on: 'quick' }, 'It is 6 wide.', none).text();
      const first = whole.indexOf('event: message');
      let asked: Promise<unknown> = Promise.resolve();
      act(() => {
        asked = chatSession().ask('How wide is it?', 'app/layout');
      });
      await act(async () => {
        send(whole.slice(0, first));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      const field = () => screen.queryByRole('textbox', { name: 'Your question' });
      expect(field()).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
      // The Effort menu reads the status when it opens, also during an answer.
      await act(() => refreshAskAiStatus());
      expect(field()).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
      await act(async () => {
        send(whole.slice(first));
        end();
        await asked;
      });
      expect(await screen.findByText(/Each maker can ask 65 questions a day/)).toBeInTheDocument();
      expect(field()).not.toBeInTheDocument();
    });

    const standard = { on: 'standard' } as const;
    const left = (onStandard: number) => ({ standard: onStandard, quick: 50, until: BACK_AT });
    const limited = { limited: true, limit: 15, backAt: BACK_AT };
    const own = /^You used your 15 free questions on Standard\. They are back at .*\./;
    beforeEach(() => useAskAiPrefs.setState({ picked: 'standard' }));

    it('counts down, and says that they are used up before the next question goes', async () => {
      show();
      answers = [answer(standard, 'One.', left(4)), answer(standard, 'Two.', left(3))];
      await ask();
      expect(screen.queryByText(/free questions? left/)).not.toBeInTheDocument();
      await ask();
      expect(screen.getByText('3 free questions left on Standard today.')).toBeInTheDocument();
      answers = [answer(standard, 'Three.', left(1)), answer(standard, 'Four.', left(0))];
      await ask();
      expect(screen.getByText('1 free question left on Standard today.')).toBeInTheDocument();
      status = { ...status, ...limited };
      await ask();
      expect(await screen.findByText(own)).toHaveTextContent(/Quick still answers\.$/);
      expect(effort('Quick')).toBeInTheDocument();

      answers = [answer({ on: 'quick' }, 'Five.', left(0))];
      await ask();
      // The line said it before the question, so the answer does not say it again.
      expect(screen.queryByText(/^Quick answered this/)).not.toBeInTheDocument();
    });

    it('says under the answer that Quick stood in, when the panel could not know it before', async () => {
      show();
      status = { ...status, ...limited };
      answers = [answer({ on: 'quick' }, 'It is 6 wide.', left(0))];
      await ask();
      expect(
        screen.getByText('Quick answered this, because Standard is used up.')
      ).toBeInTheDocument();
      expect(await screen.findByText(own)).toBeInTheDocument();
    });

    it('uses credits only after the price shows, and offers Quick for free beside it', async () => {
      const credits = { onSale: true, left: 25, open: true };
      useAskAiStore.setState({
        resting: true,
        rest: { own: true, limit: 15, backAt: Date.parse(BACK_AT) },
        credits,
      });
      status = { ...status, ...limited, credits };
      show();
      expect(screen.getByText(/^This question uses 1 credit\. You have 25 left\./)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Use Quick for free' }));
      expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
      expect(effort('Quick')).toBeInTheDocument();
      expect(screen.getByText(own)).toBeInTheDocument();
      answers = [answer({ on: 'quick' }, 'It is 6 wide.', left(0))];
      await ask();
      expect(posts[0]).toMatchObject({ level: 'standard' });
      expect(posts[0]).not.toHaveProperty('credits');
      expect(posts[0]).not.toHaveProperty('told');

      // The way back is the menu, as for each other level.
      fireEvent.click(effort('Quick') as HTMLElement);
      fireEvent.click(screen.getByRole('radio', { name: 'Standard' }));
      expect(screen.getByText(/^This question uses 1 credit\./)).toBeInTheDocument();
    });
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
        await screen.findByText(
          /^The free questions on Quick and Standard are used up\. .* This question uses 1 credit\. You have 5 left\.$/
        )
      ).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'Your question' })).toBeEnabled();
    });
  });
});
