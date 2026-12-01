import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneTrace } from '@/shared/scanTrace';
import type { ServerStep } from './serverTrace';
import { comparedTrace, useServerSharpen, type SharpenInput } from './useServerSharpen';

const mocks = vi.hoisted(() => ({ sharpen: vi.fn(), allowed: vi.fn() }));

vi.mock('./scanFlow', () => ({ sharpenOnServer: mocks.sharpen }));
vi.mock('./serverTraceConsent', () => ({ serverTraceAllowed: mocks.allowed }));

const INPUT = {} as SharpenInput;

const trace = (): SceneTrace => ({
  shapes: [],
  units: 'px',
  card: null,
  grid: null,
  reference: null,
});

/** A server run the test plays step by step, then ends with `scene`. */
function scripted() {
  let onStep: (step: ServerStep) => void = () => {};
  let finish: (scene: SceneTrace | 'none' | null) => void = () => {};
  mocks.sharpen.mockImplementationOnce(
    (_input: unknown, steps: (step: ServerStep) => void) =>
      new Promise<SceneTrace | 'none' | null>((resolve) => {
        onStep = steps;
        finish = resolve;
      })
  );
  return {
    step: (step: ServerStep) => act(() => onStep(step)),
    end: (scene: SceneTrace | 'none' | null) => act(async () => finish(scene)),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.allowed.mockResolvedValue(true);
});

describe('useServerSharpen', () => {
  it('stays off, and asks no server, unless the reader allowed it', async () => {
    mocks.allowed.mockResolvedValue(false);
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();

    await act(async () => result.current.start(INPUT, settled));

    expect(result.current.state.stage).toBe('off');
    expect(mocks.sharpen).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();
  });

  it('follows the server step by step, then settles with its scene', async () => {
    const run = scripted();
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();
    act(() => result.current.start(INPUT, settled));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));

    run.step({ kind: 'sending', fraction: 0.42 });
    expect(result.current.state.percent).toBe(42);
    run.step({ kind: 'starting' });
    expect(result.current.state.stage).toBe('starting');
    expect(result.current.state.waitingSince).not.toBeNull();
    run.step({ kind: 'finding' });
    const box = { x0: 0, y0: 0, x1: 5, y1: 5 };
    run.step({ kind: 'found', boxes: [box, box] });
    expect(result.current.state).toMatchObject({ stage: 'found', boxes: [box, box] });
    const ring = [
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      { x: 4, y: 4 },
    ];
    run.step({ kind: 'traced', index: 0, count: 2, outline: ring });
    expect(result.current.state).toMatchObject({ stage: 'tracing', tracing: 1, outlines: [ring] });
    run.step({ kind: 'traced', index: 1, count: 2, outline: null });

    const scene = trace();
    await run.end(scene);

    expect(result.current.state).toMatchObject({ stage: 'done', scene });
    expect(settled).toHaveBeenCalledWith(scene);
  });

  it.each([
    ['keeps the device trace when the server found no tool', 'none', 'device'],
    ['reports a server that failed after it found tools as busy', null, 'busy'],
  ] as const)('%s', async (_, end, stage) => {
    const run = scripted();
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();
    act(() => result.current.start(INPUT, settled));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));
    run.step({ kind: 'found', boxes: [{ x0: 0, y0: 0, x1: 5, y1: 5 }] });

    await run.end(end);

    expect(result.current.state.stage).toBe(stage);
    expect(settled).toHaveBeenCalledWith(null);
  });

  it('drops a run that a new start replaced, which then never settles', async () => {
    const first = scripted();
    const { result } = renderHook(() => useServerSharpen());
    const stale = vi.fn();
    act(() => result.current.start(INPUT, stale));
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
    const signal = mocks.sharpen.mock.calls[0][2] as AbortSignal;

    const second = scripted();
    const fresh = vi.fn();
    act(() => result.current.start(INPUT, fresh));
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(2));
    expect(signal.aborted).toBe(true);

    first.step({ kind: 'starting' });
    await first.end(trace());
    expect(stale).not.toHaveBeenCalled();
    expect(result.current.state.stage).toBe('sending');

    const scene = trace();
    await second.end(scene);
    expect(fresh).toHaveBeenCalledWith(scene);
  });

  it('shows a restored trace as done, and drops the run under way', async () => {
    const run = scripted();
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();
    act(() => result.current.start(INPUT, settled));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));

    const scene = trace();
    act(() => result.current.restore(scene));
    expect(result.current.state).toMatchObject({ stage: 'done', scene });

    await run.end(trace());
    expect(settled).not.toHaveBeenCalled();
    expect(result.current.state.scene).toBe(scene);
  });

  it('resets to off', async () => {
    scripted();
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));
    act(() => result.current.reset());
    expect(result.current.state.stage).toBe('off');
  });
});

describe('comparedTrace', () => {
  const device = trace();
  const served = trace();

  it("shows the device's trace beside the server's", () => {
    expect(comparedTrace({ scene: served, device, served })).toBe(device);
  });

  it("shows the server's trace behind the reader's edit", () => {
    expect(comparedTrace({ scene: trace(), device, served })).toBe(served);
  });

  it('has nothing to show before the server comes, or when it traced the photo alone', () => {
    expect(comparedTrace({ scene: device, device, served: null })).toBeNull();
    expect(comparedTrace({ scene: served, device: served, served })).toBeNull();
  });
});
