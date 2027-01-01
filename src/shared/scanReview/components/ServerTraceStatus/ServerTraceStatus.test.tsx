import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetSupporter, noteSupporter } from '@/shared/supporter';
import type { SupporterSheetProps } from '@/shared/supporter/components/SupporterSheet';
import { useServerTrace } from '../../serverTraceConsent';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { ServerTraceStatus } from './ServerTraceStatus';

vi.mock('@/shared/supporter/components/SupporterSheet', () => ({
  SupporterSheet: ({ from, waits, children, onClose, onSupporter }: SupporterSheetProps) => (
    <div role="dialog" aria-label={from} data-waits={waits}>
      {children}
      <button onClick={onClose}>close</button>
      <button onClick={() => onSupporter?.(true)}>arrive</button>
    </div>
  ),
}));

const show = (
  state: Partial<SharpenState>,
  props: { onServer?: boolean; canSwitch?: boolean; gained?: number | null } = {}
) => {
  const onSwitch = vi.fn();
  const onOffer = vi.fn();
  const onKeep = vi.fn();
  const onRetry = vi.fn();
  const onAsk = vi.fn();
  const onSend = vi.fn();
  const band = (now: Partial<SharpenState>) => (
    <ServerTraceStatus
      state={{ ...SHARPEN_OFF, ...now }}
      onServer={props.onServer ?? false}
      canSwitch={props.canSwitch}
      onSwitch={onSwitch}
      gained={props.gained}
      onOffer={onOffer}
      onKeep={onKeep}
      onRetry={onRetry}
      onAsk={onAsk}
      onSend={onSend}
    />
  );
  const view = render(band(state));
  const next = (now: Partial<SharpenState>) => view.rerender(band(now));
  return { ...view, next, onSwitch, onOffer, onKeep, onRetry, onAsk, onSend };
};

beforeEach(() => forgetSupporter());
afterEach(() => vi.useRealTimers());

describe('ServerTraceStatus', () => {
  it('shows nothing while no server is in play', () => {
    const { container } = show({ stage: 'off' });
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [{ stage: 'device' }, "The AI found no tool. Keeping this device's trace."],
    [{ stage: 'device', noTool: true }, 'The AI found no tool in this photo.'],
    [{ stage: 'busy' }, "The AI trace did not work. Keeping this device's trace."],
    [{ stage: 'busy', noTool: true }, 'The AI trace did not work.'],
  ] as const)('says what the server does: %o', (state, text) => {
    show(state);
    expect(screen.getAllByText(text)).not.toHaveLength(0);
  });

  it('says that the device is offline, when that is why the trace failed', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    show({ stage: 'busy', noTool: true });
    expect(
      screen.getAllByText('You are offline. Connect to the internet, then try again.')
    ).not.toHaveLength(0);
    expect(screen.queryByText('The AI trace did not work.')).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("says when the day's limit opens again, in local time", () => {
    const until = Date.parse('2026-12-12T00:00:00Z');
    const time = new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(until);
    show({ stage: 'resting', rest: { reason: 'full', until } });
    expect(
      screen.getAllByText(`AI tracing reached today's limit and is back at ${time}.`)
    ).not.toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
  });

  describe('with free traces and Supporters', () => {
    const until = new Date(2999, 0, 30, 12).toISOString();
    const moreAt = new Date(2998, 0, 10, 15, 5).toISOString();
    const hint = (body: unknown): string => {
      noteSupporter(body, 'traces');
      const { container, unmount } = show({ stage: 'off', askable: true });
      const text = container.querySelector('[data-hint]')?.textContent ?? '';
      unmount();
      return text.replace(/\s+/gu, ' ');
    };

    it('says beside the button what the maker has', () => {
      expect(hint({})).toBe('Uses 1 of your free Ask AI questions for today.');
      const free = (left: number) => ({ supporter: null, freeTraces: { left, backAt: null } });
      expect(hint(free(3))).toBe('3 free AI traces left.');
      expect(hint(free(1))).toBe('1 free AI trace left.');
      expect(hint({ supporter: { until } })).toBe('AI Pass until Jan 30, 2999');
      expect(hint({ supporter: { until, allowance: { usedPercent: 85, left: 5, moreAt } } })).toBe(
        'You have used a lot of AI. About 5 more traces for now. More comes at 3:05 PM.'
      );
      expect(hint({ supporter: { until, allowance: { usedPercent: 99, left: 0, moreAt } } })).toBe(
        '1 free AI trace left.'
      );
    });

    it('names no question of Ask AI in the offer', () => {
      noteSupporter({ supporter: null, freeTraces: { left: 2, backAt: null } }, 'traces');
      show({ stage: 'offer' });
      const offer = screen.getByRole('group');
      expect(offer).toHaveTextContent('We do not keep it. 2 free AI traces left.');
      expect(offer).not.toHaveTextContent('Ask AI');
    });

    it('tells a Supporter who used everything when more comes', () => {
      noteSupporter(
        { supporter: { until, allowance: { usedPercent: 99, left: 0, moreAt } } },
        'traces'
      );
      show({ stage: 'resting', rest: { reason: 'own', until: Date.parse(moreAt) } });
      const [text] = screen.getAllByText(/^You have used all of your AI for now\./);
      expect(text.textContent.replace(/\s+/gu, ' ')).toBe(
        'You have used all of your AI for now. More comes at 3:05 PM.'
      );
    });
  });

  it('lets the reader try a server that is not answering again', () => {
    const { onRetry } = show({
      stage: 'resting',
      rest: { reason: 'unavailable', until: Date.now() + 600_000 },
    });
    expect(screen.getAllByText('AI tracing is not available right now.')).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says that a trace is slow only once it takes longer than usual', () => {
    vi.useFakeTimers();
    show({ stage: 'starting', waitingSince: Date.now() });
    act(() => vi.advanceTimersByTime(29_000));
    expect(screen.queryByText(/taking longer than usual/)).toBeNull();
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText('taking longer than usual')).toBeInTheDocument();
    expect(
      screen.getByText(/taking longer than usual/, { selector: '.sr-only' })
    ).toBeInTheDocument();
  });

  it('offers the trace with what it gives, what it sends, and three answers', () => {
    const { onOffer } = show({ stage: 'offer' });
    expect(screen.getByRole('group', { name: 'Trace this photo with AI?' })).toBeInTheDocument();
    expect(screen.getByText(/finds each tool/)).toBeInTheDocument();
    expect(screen.getByText(/We do not keep it/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trace, and do not ask again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trace this photo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onOffer.mock.calls).toEqual([['always'], ['once'], ['no']]);
  });

  it('offers to look again for a photo the device found no tool in', () => {
    show({ stage: 'offer', noTool: true });
    expect(
      screen.getByRole('group', { name: 'No tool found. Trace this photo with AI?' })
    ).toBeInTheDocument();
  });

  it("lets the reader keep this device's trace while the server works", () => {
    const { onKeep } = show({ stage: 'starting' });
    fireEvent.click(screen.getByRole('button', { name: "Keep this device's trace" }));
    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it('offers no device trace to keep when the device found no tool', () => {
    show({ stage: 'starting', noTool: true });
    expect(screen.queryByRole('button', { name: "Keep this device's trace" })).toBeNull();
  });

  it('tries again after the server failed', () => {
    const { onRetry } = show({ stage: 'busy' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says the trace is the AI's only while it is", () => {
    show({ stage: 'done' }, { onServer: true });
    expect(screen.getAllByText('Traced with AI')).not.toHaveLength(0);
  });

  it("says the trace is this device's once the reader edits before the server comes", () => {
    show({ stage: 'done' }, { onServer: false });
    expect(screen.getAllByText('Traced on this device')).not.toHaveLength(0);
  });

  it.each([
    [4, '· 4 more tools found'],
    [1, '· 1 more tool found'],
    [-2, '· 2 tools fewer'],
  ])('says how the tools changed, %i', (gained, text) => {
    show({ stage: 'done' }, { onServer: true, gained });
    expect(screen.getByText(text, { selector: '[aria-hidden]' })).toBeInTheDocument();
    expect(
      screen.getByText(`Traced with AI ${text}`, { selector: '.sr-only' })
    ).toBeInTheDocument();
  });

  it('says nothing of a change when the count is the same', () => {
    show({ stage: 'done' }, { onServer: true, gained: 0 });
    expect(screen.queryByText(/more tool|fewer/)).toBeNull();
  });

  it('switches to the other side, and does nothing for the side on screen', () => {
    const { onSwitch } = show({ stage: 'done' }, { onServer: true, canSwitch: true });
    const sides = screen.getByRole('radiogroup', { name: 'Trace to use' });
    expect(sides).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'AI' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'AI' }));
    expect(onSwitch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'This device' }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it('offers no switch without another side, or before the server is done', () => {
    show({ stage: 'done' }, { onServer: true, canSwitch: false });
    expect(screen.queryByRole('radiogroup', { name: 'Trace to use' })).toBeNull();
    show({ stage: 'starting' }, { canSwitch: true });
    expect(screen.queryByRole('radiogroup', { name: 'Trace to use' })).toBeNull();
  });
});

describe('ServerTraceStatus, on the way to become a Supporter', () => {
  const NONE = {
    supporter: null,
    supporterOnSale: true,
    freeTraces: { left: 0, backAt: '2999-01-01T00:00:00.000Z' },
  };
  const own = { reason: 'own', until: Date.parse(NONE.freeTraces.backAt) } as const;
  const spent = (left: number) => ({
    supporter: { until: '2999-02-01T00:00:00.000Z', allowance: { usedPercent: 99, left } },
    supporterOnSale: true,
  });
  const join = (name = 'Get an AI Pass') => screen.queryByRole('button', { name });

  beforeEach(() => useServerTrace.setState({ answer: null }));

  it('opens the sheet from the rest, says where the photo goes, and sends it when the time arrives', async () => {
    noteSupporter(NONE, 'traces');
    const { container, next, onSend } = show({ stage: 'resting', rest: own });
    fireEvent.click(join() as HTMLElement);
    const sheet = await screen.findByRole('dialog', { name: 'trace' });
    expect(sheet).toHaveTextContent('The photo goes through our server to Anthropic');
    expect(sheet).toHaveAttribute('data-waits', 'trace');
    fireEvent.click(screen.getByRole('button', { name: 'arrive' }));
    expect(onSend).toHaveBeenCalledTimes(1);
    // The trace runs behind the sheet, which thanks the maker.
    next({ stage: 'starting', waitingSince: Date.now() });
    expect(screen.getByRole('dialog')).toBe(sheet);
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    expect(onSend).toHaveBeenCalledTimes(1);
    // The button that opened the sheet went away with the rest.
    expect(container.querySelector('[data-stage=starting]')).toHaveFocus();
  });

  it('does not say it again to a maker who said yes to each photo', async () => {
    useServerTrace.setState({ answer: 'allowed' });
    noteSupporter(NONE, 'traces');
    show({ stage: 'resting', rest: own });
    fireEvent.click(join() as HTMLElement);
    expect(await screen.findByRole('dialog')).not.toHaveTextContent('Anthropic');
  });

  it('opens by itself one time, when the server refuses the trace that the maker asked for', async () => {
    noteSupporter(NONE, 'traces');
    const { next } = show({ stage: 'starting', waitingSince: Date.now() });
    next({ stage: 'resting', rest: own });
    fireEvent.click(await screen.findByRole('button', { name: 'close' }));
    next({ stage: 'resting', rest: { ...own } });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(join()).toBeInTheDocument();
  });

  it('does not open again by itself when the server refuses the trace that followed the payment', async () => {
    noteSupporter(NONE, 'traces');
    const { next, onAsk } = show({ stage: 'resting', rest: own });
    fireEvent.click(join() as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'arrive' }));
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    next({ stage: 'starting', waitingSince: Date.now() });
    next({ stage: 'resting', rest: own });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(join()).toBeInTheDocument();
    // The next click of the maker counts again.
    next({ askable: true });
    fireEvent.click(screen.getByRole('button', { name: 'Trace with AI' }));
    expect(onAsk).toHaveBeenCalledTimes(1);
    next({ stage: 'starting', waitingSince: Date.now() });
    next({ stage: 'resting', rest: own });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('keeps the sheet while the band under it changes', async () => {
    noteSupporter(NONE, 'traces');
    const { next } = show({ stage: 'resting', rest: own });
    fireEvent.click(join() as HTMLElement);
    await screen.findByRole('dialog');
    next({ stage: 'off' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('offers more time to a Supporter who used all of theirs', () => {
    noteSupporter(spent(0), 'traces');
    show({ stage: 'resting', rest: own });
    expect(join('Add AI Pass days')).toBeInTheDocument();
  });

  it.each([
    ['the server sells no time', {}, own],
    ['nothing is on sale', { ...NONE, supporterOnSale: false }, own],
    ['nothing is on sale for a Supporter', { ...spent(0), supporterOnSale: false }, own],
    ['a payment would not help', spent(5), { ...own, all: true }],
    ['it would not help either after the time ended', NONE, { ...own, all: true }],
    ['the account still has a credit', NONE, { ...own, pay: { left: 1, onSale: false } }],
    ['the server does not answer', NONE, { ...own, reason: 'unavailable' }],
  ] as const)('offers nothing while %s', (_why, body, rest) => {
    noteSupporter(body, 'traces');
    const { next } = show({ stage: 'starting', waitingSince: Date.now() });
    next({ stage: 'resting', rest });
    expect(join()).toBeNull();
    expect(join('Add AI Pass days')).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('names the end of the time while the trace of a Supporter runs', () => {
    noteSupporter({ supporter: { until: '2999-01-30T12:00:00.000Z' } }, 'traces');
    show({ stage: 'starting', waitingSince: Date.now() });
    expect(screen.getAllByText(/AI Pass until Jan 30, 2999/)).not.toHaveLength(0);
  });
});

describe('ServerTraceStatus with the AI trace', () => {
  const ai = {} as const;

  it('shows the button with what a trace uses, and asks on a click', () => {
    const { onAsk } = show({ ...ai, askable: true });
    expect(screen.getByText('Uses 1 of your free Ask AI questions for today.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trace with AI' }));
    expect(onAsk).toHaveBeenCalledTimes(1);
  });

  it('says that the device found no tool, above the button', () => {
    show({ ...ai, askable: true, noTool: true });
    expect(screen.getByText('No tool found on this device.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trace with AI' })).toBeInTheDocument();
  });

  it('names Anthropic before the photo goes, and sends this photo first', () => {
    const { onOffer } = show({ ...ai, stage: 'offer' });
    const offer = screen.getByRole('group', { name: 'Trace this photo with AI?' });
    expect(offer).toHaveTextContent('Anthropic');
    expect(offer).not.toHaveTextContent('GPU');
    expect(
      within(offer)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Trace this photo', 'Trace, and do not ask again', 'Not now']);
    fireEvent.click(screen.getByRole('button', { name: 'Trace this photo' }));
    expect(onOffer).toHaveBeenLastCalledWith('once');
    fireEvent.click(screen.getByRole('button', { name: 'Trace, and do not ask again' }));
    expect(onOffer).toHaveBeenLastCalledWith('always');
  });

  it('counts the seconds while the model works, with no list of steps', () => {
    vi.useFakeTimers();
    const { container } = show({ ...ai, stage: 'starting', waitingSince: Date.now() });
    act(() => void vi.advanceTimersByTime(3000));
    expect(container).toHaveTextContent('The AI is outlining your tools… 3 s');
    expect(container.querySelector('ol')).toBeNull();
    expect(screen.getByRole('button', { name: "Keep this device's trace" })).toBeInTheDocument();
  });

  it('labels the two sides as this device and AI', () => {
    const { container } = show({ ...ai, stage: 'done' }, { onServer: true, canSwitch: true });
    expect(container).toHaveTextContent('Traced with AI');
    expect(screen.getByRole('radio', { name: 'AI' })).toBeChecked();
  });

  it('says when the free traces of the day come back', () => {
    const until = new Date(2027, 0, 5, 17, 0).getTime();
    const { container } = show({ ...ai, stage: 'resting', rest: { reason: 'own', until } });
    expect(container).toHaveTextContent("You used today's free AI traces. More at");
    expect(container).not.toHaveTextContent('GPU');
  });

  it('offers the trace for a credit when the free ones are used and the account has some', () => {
    const until = new Date(2027, 0, 5, 17, 0).getTime();
    const rest = { reason: 'own', until, pay: { left: 3, onSale: true } } as const;
    const { container, onAsk } = show({ ...ai, stage: 'resting', rest });
    expect(container).toHaveTextContent("You used today's free AI traces. More at");
    expect(container).toHaveTextContent('Credits left: 3');
    fireEvent.click(screen.getByRole('button', { name: 'Trace for 1 credit' }));
    expect(onAsk).toHaveBeenCalledWith(1);
  });

  it('names the credit in the question of a priced click, and offers no standing yes there', () => {
    const { onOffer } = show({ ...ai, stage: 'offer', price: 1 });
    const offer = screen.getByRole('group');
    expect(offer).toHaveTextContent('This trace costs 1 credit.');
    expect(offer).not.toHaveTextContent('free');
    expect(
      within(offer)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Trace for 1 credit', 'Not now']);
    fireEvent.click(screen.getByRole('button', { name: 'Trace for 1 credit' }));
    expect(onOffer).toHaveBeenCalledWith('once');
  });

  it('ties the balance to the pay button and says it to a screen reader', () => {
    const until = new Date(2027, 0, 5, 17, 0).getTime();
    const rest = { reason: 'own', until, pay: { left: 3, onSale: true } } as const;
    const { container } = show({ ...ai, stage: 'resting', rest });
    expect(screen.getByRole('button', { name: 'Trace for 1 credit' })).toHaveAccessibleDescription(
      'Credits left: 3'
    );
    expect(container.querySelector('[aria-live]')).toHaveTextContent('Credits left: 3');
  });

  it('says where credits come from to an account that has none, with no button', () => {
    const until = new Date(2027, 0, 5, 17, 0).getTime();
    const none = show({
      ...ai,
      stage: 'resting',
      rest: { reason: 'own', until, pay: { left: 0, onSale: true } },
    });
    expect(none.container).toHaveTextContent(
      'A credit traces one more photo. Buy credits in Ask AI.'
    );
    expect(screen.queryByRole('button')).toBeNull();
    none.unmount();

    const notOnSale = show({
      ...ai,
      stage: 'resting',
      rest: { reason: 'own', until, pay: { left: 0, onSale: false } },
    });
    expect(notOnSale.container).not.toHaveTextContent('credit');
  });

  it('asks with no price from the Trace with AI button', () => {
    const { onAsk } = show({ ...ai, askable: true });
    fireEvent.click(screen.getByRole('button', { name: 'Trace with AI' }));
    expect(onAsk).toHaveBeenCalledWith();
  });

  it('says that the AI found no tool, or did not work, in its own words', () => {
    const none = show({ ...ai, stage: 'device' });
    expect(none.container).toHaveTextContent("The AI found no tool. Keeping this device's trace.");
    none.unmount();
    const failed = show({ ...ai, stage: 'busy', noTool: true });
    expect(failed.container).toHaveTextContent('The AI trace did not work.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
