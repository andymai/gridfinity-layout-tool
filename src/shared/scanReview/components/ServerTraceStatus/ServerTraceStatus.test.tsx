import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { ServerTraceStatus } from './ServerTraceStatus';

const BOX = { x0: 0, y0: 0, x1: 1, y1: 1 };

const show = (
  state: Partial<SharpenState>,
  props: { onServer?: boolean; canCompare?: boolean } = {}
) => {
  const onCompare = vi.fn();
  const view = render(
    <ServerTraceStatus
      state={{ ...SHARPEN_OFF, ...state }}
      comparing={false}
      onCompare={onCompare}
      onServer={props.onServer ?? false}
      canCompare={props.canCompare}
    />
  );
  return { ...view, onCompare };
};

afterEach(() => vi.useRealTimers());

describe('ServerTraceStatus', () => {
  it('shows nothing while no server is in play', () => {
    const { container } = show({ stage: 'off' });
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [{ stage: 'sending', percent: 42 }, 'Sending the full-size photo · 42%'],
    [{ stage: 'finding' }, 'Finding tools…'],
    [{ stage: 'found', boxes: [BOX] }, 'Found 1 tool'],
    [{ stage: 'found', boxes: [BOX, BOX, BOX] }, 'Found 3 tools'],
    [{ stage: 'tracing', boxes: [BOX, BOX, BOX], tracing: 1 }, 'Tracing edges · tool 2 of 3'],
    // Past the last box, until the result comes.
    [{ stage: 'tracing', boxes: [BOX, BOX, BOX], tracing: 3 }, 'Tracing edges · tool 3 of 3'],
    [{ stage: 'device' }, 'Traced on this device'],
    [{ stage: 'busy' }, "Our GPU server is busy. Keeping this device's trace."],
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

  it("says the trace is the server's only while it is", () => {
    show({ stage: 'done' }, { onServer: true });
    expect(screen.getAllByText('Sharpened on our GPU server')).not.toHaveLength(0);
  });

  it("says the trace is this device's once the reader edits before the server comes", () => {
    show({ stage: 'done' }, { onServer: false });
    expect(screen.getAllByText('Traced on this device')).not.toHaveLength(0);
  });

  it('shows the other trace while a pointer holds Compare, and not after', () => {
    const { onCompare } = show({ stage: 'done' }, { onServer: true });
    const compare = screen.getByRole('button', { name: 'Compare' });

    fireEvent.pointerDown(compare);
    fireEvent.pointerUp(compare);
    // The click that ends the hold turns nothing on again.
    fireEvent.click(compare);

    expect(onCompare.mock.calls).toEqual([[true], [false]]);
  });

  it('turns Compare on with a click from a key or an assistive device', () => {
    const { onCompare } = show({ stage: 'done' }, { onServer: true });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(onCompare.mock.calls).toEqual([[true]]);
  });

  it('ends a hold whose pointer left the button, and still takes a click after', () => {
    const { onCompare } = show({ stage: 'done' }, { onServer: true });
    const compare = screen.getByRole('button', { name: 'Compare' });

    fireEvent.pointerDown(compare);
    fireEvent.pointerLeave(compare);
    fireEvent.click(compare);

    expect(onCompare.mock.calls).toEqual([[true], [false], [true]]);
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
