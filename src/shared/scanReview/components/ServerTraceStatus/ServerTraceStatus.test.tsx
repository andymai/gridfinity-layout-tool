import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { ServerTraceStatus } from './ServerTraceStatus';

const BOX = { x0: 0, y0: 0, x1: 1, y1: 1 };

const show = (
  state: Partial<SharpenState>,
  props: { onServer?: boolean; canSwitch?: boolean; gained?: number | null } = {}
) => {
  const onSwitch = vi.fn();
  const onOffer = vi.fn();
  const onKeep = vi.fn();
  const onRetry = vi.fn();
  const onAsk = vi.fn();
  const view = render(
    <ServerTraceStatus
      state={{ ...SHARPEN_OFF, ...state }}
      onServer={props.onServer ?? false}
      canSwitch={props.canSwitch}
      onSwitch={onSwitch}
      gained={props.gained}
      onOffer={onOffer}
      onKeep={onKeep}
      onRetry={onRetry}
      onAsk={onAsk}
    />
  );
  return { ...view, onSwitch, onOffer, onKeep, onRetry, onAsk };
};

afterEach(() => vi.useRealTimers());

describe('ServerTraceStatus', () => {
  it('shows nothing while no server is in play', () => {
    const { container } = show({ stage: 'off' });
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [{ stage: 'sending', percent: 42 }, 'Sending the photo · 42%'],
    [{ stage: 'finding' }, 'Finding tools…'],
    [{ stage: 'found', boxes: [BOX] }, 'Found 1 tool'],
    [{ stage: 'found', boxes: [BOX, BOX, BOX] }, 'Found 3 tools'],
    [{ stage: 'tracing', boxes: [BOX, BOX, BOX], tracing: 1 }, 'Tracing edges · tool 2 of 3'],
    // Past the last box, until the result comes.
    [{ stage: 'tracing', boxes: [BOX, BOX, BOX], tracing: 3 }, 'Tracing edges · tool 3 of 3'],
    [{ stage: 'device' }, 'Traced on this device'],
    [{ stage: 'busy' }, "Our GPU server didn't answer. Keeping this device's trace."],
    [{ stage: 'busy', noTool: true }, "Our GPU server didn't answer."],
  ] as const)('says what the server does: %o', (state, text) => {
    show(state);
    expect(screen.getAllByText(text)).not.toHaveLength(0);
  });

  it('says that GPU tracing is paused until its UTC day, with no button', () => {
    const rest = { reason: 'paused', until: Date.parse('2027-01-01T00:00:00Z') } as const;
    show({ stage: 'resting', rest });
    expect(
      screen.getAllByText('GPU tracing is paused until January 1. This device traced your photo.')
    ).not.toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
    show({ stage: 'resting', rest, noTool: true });
    expect(screen.getAllByText('GPU tracing is paused until January 1.')).not.toHaveLength(0);
  });

  it("says when the day's limit opens again, in local time", () => {
    const until = Date.parse('2026-12-12T00:00:00Z');
    const time = new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(until);
    show({ stage: 'resting', rest: { reason: 'full', until } });
    expect(
      screen.getAllByText(
        `GPU tracing reached today's limit and is back at ${time}. This device traced your photo.`
      )
    ).not.toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lets the reader try a server that is not answering again', () => {
    const { onRetry } = show({
      stage: 'resting',
      rest: { reason: 'unavailable', until: Date.now() + 600_000 },
    });
    expect(
      screen.getAllByText("Our GPU server isn't answering. This device traced your photo.")
    ).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('counts the seconds while a GPU starts', () => {
    vi.useFakeTimers();
    show({ stage: 'starting', waitingSince: Date.now() });
    expect(screen.getAllByText('Starting our GPU server… 0 s')).not.toHaveLength(0);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getAllByText('Starting our GPU server… 3 s')).not.toHaveLength(0);
  });

  it('says how long a GPU usually takes to start, then that this one is slow', () => {
    vi.useFakeTimers();
    show({ stage: 'starting', waitingSince: Date.now() });
    expect(screen.getByText('· usually under 30 s')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(30_000));
    expect(screen.getByText('· taking longer than usual')).toBeInTheDocument();
    expect(
      screen.getByText(/taking longer than usual/, { selector: '.sr-only' })
    ).toBeInTheDocument();
  });

  it('offers the server with what it gives, what it sends, and three answers', () => {
    const { onOffer } = show({ stage: 'offer' });
    expect(screen.getByRole('group', { name: 'Get a sharper trace' })).toBeInTheDocument();
    expect(screen.getByText(/finds more tools/)).toBeInTheDocument();
    expect(screen.getByText(/keeps no copy/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Always' }));
    fireEvent.click(screen.getByRole('button', { name: 'Just this one' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onOffer.mock.calls).toEqual([['always'], ['once'], ['no']]);
  });

  it('offers to look again for a photo the device found no tool in', () => {
    show({ stage: 'offer', noTool: true });
    expect(
      screen.getByRole('group', { name: 'No tool found. Look again on our GPU server?' })
    ).toBeInTheDocument();
  });

  it("lets the reader keep this device's trace while the server works", () => {
    const { onKeep } = show({ stage: 'finding' });
    fireEvent.click(screen.getByRole('button', { name: "Keep this device's trace" }));
    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it('offers no device trace to keep when the device found no tool', () => {
    show({ stage: 'finding', noTool: true });
    expect(screen.queryByRole('button', { name: "Keep this device's trace" })).toBeNull();
  });

  it('tries again after the server failed', () => {
    const { onRetry } = show({ stage: 'busy' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says the trace is the server's only while it is", () => {
    show({ stage: 'done' }, { onServer: true });
    expect(screen.getAllByText('Sharpened on our GPU server')).not.toHaveLength(0);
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
      screen.getByText(`Sharpened on our GPU server ${text}`, { selector: '.sr-only' })
    ).toBeInTheDocument();
  });

  it('says nothing of a change when the count is the same', () => {
    show({ stage: 'done' }, { onServer: true, gained: 0 });
    expect(screen.queryByText(/more tool|fewer/)).toBeNull();
  });

  it.each([
    ['sending', ['current', 'next', 'next']],
    ['starting', ['current', 'next', 'next']],
    ['finding', ['done', 'current', 'next']],
    ['tracing', ['done', 'done', 'current']],
  ] as const)('marks the step the server is on: %s', (stage, steps) => {
    const { container } = show({ stage });
    const shown = [...container.querySelectorAll('[data-step]')];
    expect(shown.map((step) => step.textContent)).toEqual([
      'Send photo',
      'Find tools',
      'Trace edges',
    ]);
    expect(shown.map((step) => step.getAttribute('data-step'))).toEqual(steps);
  });

  it('shows no steps once the server is done or failed', () => {
    for (const stage of ['done', 'busy', 'device'] as const) {
      const { container, unmount } = show({ stage });
      expect(container.querySelector('[data-step]')).toBeNull();
      unmount();
    }
  });

  it('brings the server back for a photo the reader let it go for', () => {
    const { onAsk } = show({ stage: 'off', askable: true });
    fireEvent.click(screen.getByRole('button', { name: 'Sharpen on our GPU server' }));
    expect(onAsk).toHaveBeenCalledTimes(1);
  });

  it('switches to the other side, and does nothing for the side on screen', () => {
    const { onSwitch } = show({ stage: 'done' }, { onServer: true, canSwitch: true });
    const sides = screen.getByRole('radiogroup', { name: 'Trace to use' });
    expect(sides).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Our GPU server' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Our GPU server' }));
    expect(onSwitch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'This device' }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it('offers no switch without another side, or before the server is done', () => {
    show({ stage: 'done' }, { onServer: true, canSwitch: false });
    expect(screen.queryByRole('radiogroup', { name: 'Trace to use' })).toBeNull();
    show({ stage: 'finding' }, { canSwitch: true });
    expect(screen.queryByRole('radiogroup', { name: 'Trace to use' })).toBeNull();
  });
});

describe('ServerTraceStatus with the AI trace', () => {
  const ai = { model: true } as const;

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
