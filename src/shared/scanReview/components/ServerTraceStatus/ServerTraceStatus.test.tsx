import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { ServerTraceStatus } from './ServerTraceStatus';

const BOX = { x0: 0, y0: 0, x1: 1, y1: 1 };

const show = (
  state: Partial<SharpenState>,
  props: { onServer?: boolean; canCompare?: boolean; comparing?: boolean } = {}
) => {
  const onCompare = vi.fn();
  const onOffer = vi.fn();
  const onKeep = vi.fn();
  const onRetry = vi.fn();
  const view = render(
    <ServerTraceStatus
      state={{ ...SHARPEN_OFF, ...state }}
      comparing={props.comparing ?? false}
      onCompare={onCompare}
      onServer={props.onServer ?? false}
      canCompare={props.canCompare}
      onOffer={onOffer}
      onKeep={onKeep}
      onRetry={onRetry}
    />
  );
  return { ...view, onCompare, onOffer, onKeep, onRetry };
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

  describe('Compare', () => {
    let now = 0;
    beforeEach(() => {
      now = 1_000;
      vi.spyOn(Date, 'now').mockImplementation(() => now);
    });
    afterEach(() => vi.restoreAllMocks());

    const button = () => screen.getByRole('button', { name: 'Compare' });
    // A pointer's own click carries a count; one from a key or an assistive device does not.
    const pointerClick = () => fireEvent.click(button(), { detail: 1 });

    it('switches to the other trace on a tap, and stays there', () => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true });
      fireEvent.pointerDown(button());
      now += 120;
      fireEvent.pointerUp(button());
      // A touch leaves the button after it lifts, then clicks.
      fireEvent.pointerLeave(button());
      pointerClick();
      expect(onCompare.mock.calls).toEqual([[true]]);
    });

    it('switches back on the next tap', () => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true, comparing: true });
      fireEvent.pointerDown(button());
      now += 120;
      fireEvent.pointerUp(button());
      pointerClick();
      expect(onCompare.mock.calls).toEqual([[false]]);
    });

    it.each([
      ['off', false],
      ['on', true],
    ])('only looks while a longer press holds it, from %s', (_, comparing) => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true, comparing });
      fireEvent.pointerDown(button());
      now += 600;
      fireEvent.pointerUp(button());
      pointerClick();
      expect(onCompare.mock.calls).toEqual([[!comparing], [comparing]]);
    });

    it('cancels a press whose pointer slides off, and switches nothing after', () => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true });
      fireEvent.pointerDown(button());
      fireEvent.pointerLeave(button());
      pointerClick();
      expect(onCompare.mock.calls).toEqual([[true], [false]]);
    });

    it('takes no press from a button other than the main one', () => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true });
      fireEvent.pointerDown(button(), { button: 2 });
      fireEvent.pointerUp(button(), { button: 2 });
      expect(onCompare).not.toHaveBeenCalled();
    });

    it('keeps the first finger in charge of the press while a second one comes and goes', () => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true });
      fireEvent.pointerDown(button(), { pointerId: 1 });
      now += 600;
      fireEvent.pointerDown(button(), { pointerId: 2 });
      fireEvent.pointerUp(button(), { pointerId: 2 });
      fireEvent.pointerLeave(button(), { pointerId: 2 });
      expect(onCompare.mock.calls).toEqual([[true]]);

      fireEvent.pointerUp(button(), { pointerId: 1 });
      expect(onCompare.mock.calls).toEqual([[true], [false]]);
    });

    it('takes a new press after the button went away in the middle of one', () => {
      const status = (canCompare: boolean, onCompare: () => void) => (
        <ServerTraceStatus
          state={{ ...SHARPEN_OFF, stage: 'done' }}
          comparing={false}
          onCompare={onCompare}
          onServer
          canCompare={canCompare}
        />
      );
      const { onCompare, rerender } = show({ stage: 'done' }, { onServer: true });
      fireEvent.pointerDown(button());
      rerender(status(false, onCompare));
      rerender(status(true, onCompare));
      fireEvent.pointerDown(button());
      expect(onCompare.mock.calls).toEqual([[true], [true]]);
    });

    it('lets a touch that slides off the button leave it', () => {
      show({ stage: 'done' }, { onServer: true });
      const release = vi.spyOn(Element.prototype, 'releasePointerCapture');
      vi.spyOn(Element.prototype, 'hasPointerCapture').mockReturnValue(true);
      fireEvent.pointerDown(button(), { pointerId: 7 });
      expect(release).toHaveBeenCalledWith(7);
    });

    it('switches on a click from a key or an assistive device, even after a press', () => {
      const { onCompare } = show({ stage: 'done' }, { onServer: true });
      fireEvent.pointerDown(button());
      now += 120;
      fireEvent.pointerUp(button());
      fireEvent.click(button());
      expect(onCompare.mock.calls).toEqual([[true], [true]]);
    });

    it('keeps iOS from ending a long press with its callout or a text selection', () => {
      show({ stage: 'done' }, { onServer: true });
      expect(button().className).toContain('[-webkit-touch-callout:none]');
      expect(button().className).toContain('select-none');
    });
  });

  it('offers no Compare without another trace, or before the server is done', () => {
    show({ stage: 'done' }, { onServer: true, canCompare: false });
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull();
    show({ stage: 'finding' });
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull();
  });

  it('keeps a press on it from reaching the photo under it', () => {
    const onPhoto = vi.fn();
    render(
      <div onPointerDown={onPhoto}>
        <ServerTraceStatus
          state={{ ...SHARPEN_OFF, stage: 'finding' }}
          comparing={false}
          onCompare={() => {}}
          onServer={false}
        />
      </div>
    );
    fireEvent.pointerDown(screen.getByText('Finding tools…', { selector: '[aria-hidden]' }));
    expect(onPhoto).not.toHaveBeenCalled();
  });
});
