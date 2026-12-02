import { act, fireEvent, render, screen } from '@testing-library/react';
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
    />
  );
  return { ...view, onSwitch, onOffer, onKeep, onRetry };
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

  it('offers the server with Always, Just this one and Not now', () => {
    const { onOffer } = show({ stage: 'offer' });
    expect(
      screen.getByRole('group', { name: 'Sharpen this trace on our GPU server?' })
    ).toBeInTheDocument();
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
    [4, 'Sharpened on our GPU server · 4 more tools found'],
    [1, 'Sharpened on our GPU server · 1 more tool found'],
    [-2, 'Sharpened on our GPU server · 2 tools fewer'],
    [0, 'Sharpened on our GPU server'],
  ])('says how the tools changed, %i', (gained, text) => {
    show({ stage: 'done' }, { onServer: true, gained });
    expect(screen.getByText(text, { selector: '[aria-hidden]' })).toBeInTheDocument();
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

  it('keeps a press on it from reaching the photo under it', () => {
    const onPhoto = vi.fn();
    render(
      <div onPointerDown={onPhoto}>
        <ServerTraceStatus state={{ ...SHARPEN_OFF, stage: 'finding' }} onServer={false} />
      </div>
    );
    fireEvent.pointerDown(screen.getByText('Finding tools…', { selector: '[aria-hidden]' }));
    expect(onPhoto).not.toHaveBeenCalled();
  });
});
