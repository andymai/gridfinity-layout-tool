import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneTrace } from '@/shared/scanTrace';
import type * as ScanFlow from './scanFlow';
import type { ServerStep } from './serverTrace';
import type { TraceRest } from './serverTraceConsent';
import { toolsGained, useServerSharpen, type SharpenInput } from './useServerSharpen';

const mocks = vi.hoisted(() => ({
  sharpen: vi.fn(),
  kept: vi.fn(),
  forget: vi.fn(),
  allowed: vi.fn(),
  unasked: vi.fn(),
  once: false,
  setAnswer: vi.fn(),
  answer: null as 'allowed' | 'declined' | null,
  rest: null as TraceRest | null,
  ai: false,
  refused: false,
  door: true,
}));

vi.mock('./scanFlow', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanFlow>()),
  sharpenOnServer: mocks.sharpen,
  modelSceneFor: mocks.kept,
  forgetModelAnswer: mocks.forget,
  modelRefused: () => mocks.refused,
}));
vi.mock('./serverTraceConsent', () => ({
  aiTraceOn: () => mocks.ai,
  checkServerTraceDoor: () => Promise.resolve(mocks.door),
  serverTraceAllowed: (credits?: number) =>
    mocks.once ? Promise.resolve(true) : mocks.allowed(credits),
  serverTraceUnasked: mocks.unasked,
  serverTraceResting: () => Promise.resolve(mocks.answer === 'declined' ? null : mocks.rest),
  activeRest: () => mocks.rest,
  setRest: (rest: TraceRest | null) => {
    mocks.rest = rest;
  },
  allowThisPhoto: () => {
    mocks.once = true;
  },
  endThisPhoto: () => {
    mocks.once = false;
  },
  useServerTrace: { getState: () => ({ setAnswer: mocks.setAnswer, answer: mocks.answer }) },
  traceAnswer: () => mocks.answer,
}));

const INPUT = { hints: [{}] } as unknown as SharpenInput;
// A rest that has ended moves the hook off `resting` on a 0 ms timer, so a
// test that reads `resting` needs one that ends after the test does.
const DAY_MS = 86_400_000;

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
  mocks.kept.mockReturnValue(null);
  mocks.allowed.mockResolvedValue(true);
  mocks.unasked.mockResolvedValue(false);
  mocks.once = false;
  mocks.answer = null;
  mocks.ai = false;
  mocks.refused = false;
  mocks.door = true;
  mocks.rest = null;
  mocks.setAnswer.mockImplementation((answer: 'allowed' | 'declined') => {
    mocks.answer = answer;
    mocks.allowed.mockResolvedValue(answer === 'allowed');
    mocks.unasked.mockResolvedValue(false);
  });
});

/** A reader with no standing answer, offered the server for a photo. */
async function offered() {
  mocks.allowed.mockResolvedValue(false);
  mocks.unasked.mockResolvedValue(true);
  const view = renderHook(() => useServerSharpen());
  const settled = vi.fn();
  await act(async () => view.result.current.start(INPUT, settled));
  return { ...view, settled };
}

describe('the GPU trace asked for again while it rests', () => {
  it('shows the rest, as it did before the AI trace had a price', async () => {
    mocks.ai = false;
    mocks.answer = 'allowed';
    mocks.allowed.mockResolvedValue(true);
    const { result } = renderHook(() => useServerSharpen());
    const run = scripted();
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
    act(() => result.current.keep());
    await run.end(null);
    expect(result.current.state.askable).toBe(true);

    const rest: TraceRest = { reason: 'full', until: Date.now() + DAY_MS };
    mocks.rest = rest;
    mocks.allowed.mockResolvedValue(false);
    act(() => result.current.ask());

    await waitFor(() => expect(result.current.state).toMatchObject({ stage: 'resting', rest }));
  });
});

describe('useServerSharpen with the AI trace', () => {
  beforeEach(() => {
    mocks.ai = true;
    mocks.allowed.mockImplementation(() => Promise.resolve(mocks.answer === 'allowed'));
    mocks.unasked.mockImplementation(() => Promise.resolve(mocks.answer === null));
  });

  it('sends nothing by itself, also for a reader who said yes before, and shows the button', async () => {
    mocks.answer = 'allowed';
    const onSettled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());

    act(() => result.current.start(INPUT, onSettled));

    await waitFor(() => expect(result.current.state.askable).toBe(true));
    expect(result.current.state).toMatchObject({ stage: 'off', model: true, noTool: false });
    expect(onSettled).toHaveBeenCalledWith(null);
    expect(mocks.sharpen).not.toHaveBeenCalled();
  });

  it('holds a photo with no tool of the device for the click', async () => {
    const onSettled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());

    act(() => result.current.start({ ...INPUT, hints: [] }, onSettled));

    await waitFor(() => expect(result.current.state.askable).toBe(true));
    expect(result.current.state.noTool).toBe(true);
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('shows no button where the site has no AI trace, or the reader said Never', async () => {
    const onSettled = vi.fn();
    mocks.door = false;
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT, onSettled));
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(result.current.state.askable).toBe(false);

    mocks.door = true;
    mocks.answer = 'declined';
    act(() => result.current.start(INPUT, onSettled));
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(2));
    expect(result.current.state.askable).toBe(false);
  });

  it('asks a reader with no answer on the click, and sends on a yes', async () => {
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));

    act(() => result.current.ask());
    expect(result.current.state).toMatchObject({ stage: 'offer', model: true });
    expect(mocks.sharpen).not.toHaveBeenCalled();

    const run = scripted();
    act(() => result.current.answerOffer('once'));
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
    expect(mocks.sharpen.mock.calls[0][3]).toBe(true);
    const scene = trace();
    await run.end(scene);
    expect(result.current.state).toMatchObject({ stage: 'done', scene, model: true });
  });

  it('asks again, and sends nothing, when the Labs switch changed under the question', async () => {
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));
    act(() => result.current.ask());
    expect(result.current.state).toMatchObject({ stage: 'offer', model: true });

    mocks.ai = false;
    act(() => result.current.answerOffer('always'));

    await waitFor(() =>
      expect(result.current.state).toMatchObject({ stage: 'offer', model: false })
    );
    expect(mocks.setAnswer).not.toHaveBeenCalled();
    expect(mocks.sharpen).not.toHaveBeenCalled();
  });

  it('lets a trace that the reader clicked for finish through a new search, for that search', async () => {
    mocks.answer = 'allowed';
    const first = vi.fn();
    const second = vi.fn();
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT, first));
    await waitFor(() => expect(result.current.state.askable).toBe(true));
    const run = scripted();
    act(() => result.current.ask());
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
    first.mockClear();

    const newer = { hints: [{}, {}] } as unknown as SharpenInput;
    act(() => result.current.start(newer, second));
    expect(mocks.sharpen.mock.calls[0][2].aborted).toBe(false);
    expect(mocks.sharpen.mock.calls[0][4]()).toBe(newer);

    const scene = trace();
    await run.end(scene);
    expect(result.current.state).toMatchObject({ stage: 'done', scene });
    expect(second).toHaveBeenCalledWith(scene);
    expect(first).not.toHaveBeenCalled();
    expect(mocks.sharpen).toHaveBeenCalledTimes(1);
  });

  it('stops a trace that the reader clicked for when the photo goes', async () => {
    mocks.answer = 'allowed';
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));
    scripted();
    act(() => result.current.ask());
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));

    act(() => result.current.reset());
    expect(mocks.sharpen.mock.calls[0][2].aborted).toBe(true);
  });

  it('follows the rules of the other trace when the switch changed under the button', async () => {
    mocks.answer = 'allowed';
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));

    // The GPU trace, which this reader has no answer for.
    mocks.ai = false;
    mocks.answer = null;
    act(() => result.current.ask());

    await waitFor(() =>
      expect(result.current.state).toMatchObject({ stage: 'offer', model: false })
    );
    expect(mocks.sharpen).not.toHaveBeenCalled();
  });

  it('keeps the window, with Try again, when a trace that the reader asked for fails', async () => {
    mocks.answer = 'allowed';
    const onSettled = vi.fn();
    const noTool = { hints: [] } as unknown as SharpenInput;
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(noTool, onSettled));
    await waitFor(() => expect(result.current.state.askable).toBe(true));
    const run = scripted();
    act(() => result.current.ask());
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));

    await run.end(null);

    expect(result.current.state).toMatchObject({ stage: 'busy', noTool: true });
    // The second argument holds a photo with no tool of the device's on its band.
    expect(onSettled).toHaveBeenLastCalledWith(null, true);
  });

  it('gives a new search the answer that the photo already has, and asks nothing', async () => {
    mocks.answer = 'allowed';
    const scene = trace();
    mocks.kept.mockReturnValue(scene);
    const onSettled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());

    act(() => result.current.start(INPUT, onSettled));

    await waitFor(() => expect(result.current.state).toMatchObject({ stage: 'done', scene }));
    expect(mocks.kept).toHaveBeenCalledWith(INPUT);
    expect(onSettled).toHaveBeenCalledWith(scene);
    expect(mocks.sharpen).not.toHaveBeenCalled();
  });

  it('shows no kept answer to a reader who said Never since, and forgets it', async () => {
    mocks.answer = 'declined';
    mocks.kept.mockReturnValue(trace());
    const onSettled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());

    act(() => result.current.start(INPUT, onSettled));

    await waitFor(() => expect(onSettled).toHaveBeenCalledWith(null));
    expect(result.current.state).toMatchObject({ stage: 'off', scene: null, askable: false });
    expect(mocks.forget).toHaveBeenCalledWith(INPUT);
  });

  it('says that the AI found no tool where the search of that answer holds none', async () => {
    mocks.kept.mockReturnValue('none');
    const onSettled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT, onSettled));
    await waitFor(() => expect(result.current.state.stage).toBe('device'));
    expect(onSettled).toHaveBeenCalledWith(null);
  });

  it('forgets the answer of a photo when the reader keeps the trace of the device', async () => {
    mocks.answer = 'allowed';
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));
    act(() => result.current.keep());
    expect(mocks.forget).toHaveBeenCalledWith(INPUT);
  });

  describe('when the free traces of the day are used', () => {
    const rest: TraceRest = {
      reason: 'own',
      until: Date.now() + DAY_MS,
      pay: { left: 3, onSale: true },
    };
    beforeEach(() => {
      mocks.rest = rest;
      // As the consent does: a rest holds a free trace, and a credit goes past it.
      mocks.allowed.mockImplementation((credits = 0) =>
        Promise.resolve(mocks.answer === 'allowed' && credits > 0)
      );
    });

    it('sends a trace for the credits that the reader clicked on', async () => {
      mocks.answer = 'allowed';
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state).toMatchObject({ stage: 'resting', rest }));
      expect(mocks.sharpen).not.toHaveBeenCalled();

      scripted();
      act(() => result.current.ask(1));

      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
      expect(mocks.sharpen.mock.calls[0][3]).toBe(true);
      expect(mocks.sharpen.mock.calls[0][5]).toBe(1);
    });

    it('says that a paid trace did not work, and not that the free ones are used', async () => {
      mocks.answer = 'allowed';
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));

      const run = scripted();
      act(() => result.current.ask(1));
      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
      await run.end(null);

      expect(result.current.state.stage).toBe('busy');
    });

    it('shows what the account has left when a paid trace found too few credits', async () => {
      mocks.answer = 'allowed';
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));

      const run = scripted();
      act(() => result.current.ask(1));
      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
      const none: TraceRest = { ...rest, pay: { left: 0, onSale: true } };
      mocks.rest = none;
      mocks.refused = true;
      await run.end(null);

      expect(result.current.state).toMatchObject({ stage: 'resting', rest: none });
    });

    it('asks where the photo may go before it spends a credit', async () => {
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));

      act(() => result.current.ask(1));
      expect(result.current.state).toMatchObject({ stage: 'offer', model: true });
      expect(mocks.sharpen).not.toHaveBeenCalled();

      scripted();
      act(() => result.current.answerOffer('once'));
      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
      expect(mocks.sharpen.mock.calls[0][5]).toBe(1);
    });

    it('spends nothing for an account with too few credits', async () => {
      mocks.answer = 'allowed';
      mocks.rest = { ...rest, pay: { left: 0, onSale: true } };
      mocks.allowed.mockResolvedValue(true);
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));

      act(() => result.current.ask(1));
      await act(async () => {});

      expect(mocks.sharpen).not.toHaveBeenCalled();
      expect(result.current.state.stage).toBe('resting');
    });

    it('spends nothing for a click with no price, and shows the rest in place of a dead button', async () => {
      mocks.answer = 'allowed';
      mocks.allowed.mockResolvedValue(true);
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));

      act(() => result.current.ask());
      await act(async () => {});

      expect(mocks.sharpen).not.toHaveBeenCalled();
      expect(result.current.state).toMatchObject({ stage: 'resting', rest });
    });

    it('names the price in the question, and keeps the offer after Not now', async () => {
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));

      act(() => result.current.ask(1));
      expect(result.current.state).toMatchObject({ stage: 'offer', price: 1 });

      act(() => result.current.answerOffer('no'));
      expect(result.current.state).toMatchObject({ stage: 'resting', rest, price: 0 });
      expect(mocks.sharpen).not.toHaveBeenCalled();
    });

    it('keeps the offer when the reader keeps the trace of the device during a paid trace', async () => {
      mocks.answer = 'allowed';
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));
      scripted();
      act(() => result.current.ask(1));
      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));

      act(() => result.current.keep());

      expect(result.current.state).toMatchObject({ stage: 'resting', rest });
    });

    it('says that a paid trace did not work, also when its charge changed the balance', async () => {
      mocks.answer = 'allowed';
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));
      const run = scripted();
      act(() => result.current.ask(1));
      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
      mocks.rest = { ...rest, pay: { left: 2, onSale: true } };
      await run.end(null);

      expect(result.current.state.stage).toBe('busy');
    });

    it('spends no credit on Try again after a paid trace failed', async () => {
      mocks.answer = 'allowed';
      const { result } = renderHook(() => useServerSharpen());
      act(() => result.current.start(INPUT));
      await waitFor(() => expect(result.current.state.stage).toBe('resting'));
      const run = scripted();
      act(() => result.current.ask(1));
      await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
      await run.end(null);
      expect(result.current.state.stage).toBe('busy');

      act(() => result.current.retry());

      await waitFor(() => expect(result.current.state).toMatchObject({ stage: 'resting', rest }));
      expect(mocks.sharpen).toHaveBeenCalledTimes(1);
    });
  });

  it('sends no credits from the question of a click that named no price', async () => {
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));
    act(() => result.current.ask());
    expect(result.current.state).toMatchObject({ stage: 'offer', price: 0 });
    scripted();
    act(() => result.current.answerOffer('once'));
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
    expect(mocks.sharpen.mock.calls[0][5]).toBe(0);
  });

  it('sends on the click with no question for a reader who said not to ask', async () => {
    mocks.answer = 'allowed';
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.askable).toBe(true));

    const run = scripted();
    act(() => result.current.ask());
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(1));
    expect(mocks.sharpen.mock.calls[0][3]).toBe(true);
    await run.end('none');
    expect(result.current.state.stage).toBe('device');
  });

  it('says when the free traces are used, in place of the button', async () => {
    mocks.rest = { reason: 'own', until: Date.now() + DAY_MS };
    const onSettled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());

    act(() => result.current.start(INPUT, onSettled));

    await waitFor(() => expect(result.current.state.stage).toBe('resting'));
    expect(result.current.state).toMatchObject({ model: true, rest: mocks.rest });
    expect(onSettled).toHaveBeenCalledWith(null, true);
  });
});

describe('useServerSharpen', () => {
  it('stays off, and asks no server, when the reader said Never', async () => {
    mocks.allowed.mockResolvedValue(false);
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();

    await act(async () => result.current.start(INPUT, settled));

    expect(result.current.state.stage).toBe('off');
    expect(mocks.sharpen).not.toHaveBeenCalled();
    expect(settled).toHaveBeenCalledWith(null);
  });

  it('offers the server, and sends nothing, to a reader with no answer', async () => {
    const { result, settled } = await offered();

    expect(result.current.state.stage).toBe('offer');
    expect(result.current.state.noTool).toBe(false);
    expect(mocks.sharpen).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();
  });

  it('says when the offer is for a photo the device found no tool in', async () => {
    mocks.allowed.mockResolvedValue(false);
    mocks.unasked.mockResolvedValue(true);
    const { result } = renderHook(() => useServerSharpen());
    await act(async () => result.current.start({ hints: [] } as unknown as SharpenInput));
    expect(result.current.state.noTool).toBe(true);
  });

  it('sends the photo on Just this one, and its searches, but not the next photo', async () => {
    const { result } = await offered();
    scripted();
    await act(async () => result.current.answerOffer('once'));
    expect(mocks.sharpen).toHaveBeenCalledTimes(1);
    expect(mocks.setAnswer).not.toHaveBeenCalled();

    scripted();
    await act(async () => result.current.start(INPUT));
    expect(mocks.sharpen).toHaveBeenCalledTimes(2);

    act(() => result.current.reset());
    await act(async () => result.current.start(INPUT));
    expect(mocks.sharpen).toHaveBeenCalledTimes(2);
    expect(result.current.state.stage).toBe('offer');
  });

  it('keeps Always as the answer, and sends the photo', async () => {
    const { result } = await offered();
    scripted();
    await act(async () => result.current.answerOffer('always'));
    expect(mocks.setAnswer).toHaveBeenCalledWith('allowed');
    expect(mocks.sharpen).toHaveBeenCalledTimes(1);
  });

  it('lets the photo go on Not now, for its later searches too', async () => {
    const { result, settled } = await offered();
    act(() => result.current.answerOffer('no'));
    expect(result.current.state.stage).toBe('off');
    expect(settled).toHaveBeenCalledWith(null);

    await act(async () => result.current.start(INPUT));
    expect(result.current.state.stage).toBe('off');
    expect(mocks.sharpen).not.toHaveBeenCalled();
    expect(mocks.setAnswer).not.toHaveBeenCalled();

    act(() => result.current.reset());
    await act(async () => result.current.start(INPUT));
    expect(result.current.state.stage).toBe('offer');
  });

  it('offers the server again after Not now, and runs it on a yes', async () => {
    const { result, settled } = await offered();
    act(() => result.current.answerOffer('no'));
    expect(result.current.state).toMatchObject({ stage: 'off', askable: true });

    act(() => result.current.ask());
    expect(result.current.state).toMatchObject({ stage: 'offer', askable: false });
    expect(mocks.sharpen).not.toHaveBeenCalled();

    const run = scripted();
    await act(async () => result.current.answerOffer('once'));
    expect(result.current.state.stage).toBe('sending');
    const scene = trace();
    await run.end(scene);
    expect(settled).toHaveBeenLastCalledWith(scene);
  });

  it('keeps the way back for a later search of a photo that got a Not now', async () => {
    const { result } = await offered();
    act(() => result.current.answerOffer('no'));
    await act(async () => result.current.start(INPUT));
    expect(result.current.state).toMatchObject({ stage: 'off', askable: true });
  });

  it('runs the server again, with no offer, for a reader who said Always and kept the device', async () => {
    mocks.answer = 'allowed';
    scripted();
    const { result } = renderHook(() => useServerSharpen());
    await act(async () => result.current.start(INPUT));
    act(() => result.current.keep());
    expect(result.current.state).toMatchObject({ stage: 'off', askable: true });

    scripted();
    await act(async () => result.current.ask());
    expect(result.current.state.stage).toBe('sending');
    expect(mocks.sharpen).toHaveBeenCalledTimes(2);
  });

  it('gives a reader who said Never no way to ask from the photo', async () => {
    mocks.answer = 'declined';
    mocks.allowed.mockResolvedValue(false);
    const { result } = renderHook(() => useServerSharpen());
    await act(async () => result.current.start(INPUT));
    expect(result.current.state).toMatchObject({ stage: 'off', askable: false });
    act(() => result.current.ask());
    expect(result.current.state.stage).toBe('off');
  });

  it("stops the run on keep, and settles with the device's trace", async () => {
    scripted();
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();
    act(() => result.current.start(INPUT, settled));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));
    const signal = (mocks.sharpen.mock.calls[0] as [unknown, unknown, AbortSignal])[2];

    act(() => result.current.keep());

    expect(signal.aborted).toBe(true);
    expect(result.current.state.stage).toBe('off');
    expect(settled).toHaveBeenCalledWith(null);
  });

  it('sends the photo again on Try again after the server failed', async () => {
    const run = scripted();
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();
    act(() => result.current.start(INPUT, settled));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));
    await run.end(null);
    expect(result.current.state.stage).toBe('busy');

    const again = scripted();
    act(() => result.current.retry());
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(2));
    await again.end(trace());
    expect(result.current.state.stage).toBe('done');
  });

  it('shows the rest in place of the offer, and sends nothing', async () => {
    mocks.allowed.mockResolvedValue(false);
    mocks.unasked.mockResolvedValue(true);
    mocks.rest = { reason: 'paused', until: Date.now() + DAY_MS };
    const { result } = renderHook(() => useServerSharpen());
    const settled = vi.fn();
    await act(async () => result.current.start({ hints: [] } as unknown as SharpenInput, settled));

    expect(result.current.state).toMatchObject({
      stage: 'resting',
      rest: mocks.rest,
      noTool: true,
    });
    expect(mocks.sharpen).not.toHaveBeenCalled();
    expect(mocks.unasked).not.toHaveBeenCalled();
    expect(settled).toHaveBeenCalledWith(null, true);
  });

  it('shows the rest to a reader who said Always, and nothing to one who said Never', async () => {
    mocks.allowed.mockResolvedValue(false);
    mocks.rest = { reason: 'full', until: Date.now() + DAY_MS };
    mocks.answer = 'allowed';
    const { result } = renderHook(() => useServerSharpen());
    await act(async () => result.current.start(INPUT));
    expect(result.current.state.stage).toBe('resting');

    mocks.answer = 'declined';
    await act(async () => result.current.start(INPUT));
    expect(result.current.state.stage).toBe('off');
  });

  it('offers the server again when the rest ends, and sends the photo on a yes', async () => {
    vi.useFakeTimers();
    try {
      mocks.allowed.mockImplementation(() => Promise.resolve(mocks.rest === null));
      mocks.answer = 'allowed';
      mocks.rest = { reason: 'full', until: Date.now() + 60_000 };
      const { result } = renderHook(() => useServerSharpen());
      await act(async () => result.current.start(INPUT));
      expect(result.current.state.stage).toBe('resting');

      act(() => vi.advanceTimersByTime(59_000));
      expect(result.current.state.stage).toBe('resting');
      mocks.rest = null;
      act(() => vi.advanceTimersByTime(1_000));
      expect(result.current.state).toMatchObject({ stage: 'off', askable: true });

      mocks.sharpen.mockResolvedValueOnce(trace());
      await act(async () => result.current.ask());
      expect(mocks.sharpen).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a pause past the longest timer on screen', async () => {
    vi.useFakeTimers();
    try {
      mocks.allowed.mockResolvedValue(false);
      mocks.answer = 'allowed';
      mocks.rest = { reason: 'paused', until: Date.now() + 30 * 86_400_000 };
      const { result } = renderHook(() => useServerSharpen());
      await act(async () => result.current.start(INPUT));
      act(() => vi.advanceTimersByTime(1_000));
      expect(result.current.state.stage).toBe('resting');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the rest that a refused token gives, in place of a failure', async () => {
    const run = scripted();
    const settled = vi.fn();
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT, settled));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));
    mocks.rest = { reason: 'paused', until: Date.now() + DAY_MS };
    await run.end(null);
    expect(result.current.state).toMatchObject({ stage: 'resting', rest: mocks.rest });
    expect(settled).toHaveBeenLastCalledWith(null, true);
  });

  it('fails a photo the server never took, and Try again sends past the rest it left', async () => {
    const run = scripted();
    const { result } = renderHook(() => useServerSharpen());
    act(() => result.current.start(INPUT));
    await waitFor(() => expect(result.current.state.stage).toBe('sending'));
    mocks.rest = { reason: 'unavailable', until: Date.now() + 600_000 };
    await run.end(null);
    expect(result.current.state.stage).toBe('busy');

    mocks.allowed.mockImplementation(() => Promise.resolve(mocks.rest === null));
    const again = scripted();
    act(() => result.current.retry());
    await waitFor(() => expect(mocks.sharpen).toHaveBeenCalledTimes(2));
    expect(mocks.rest).toBeNull();
    await again.end(trace());
    expect(result.current.state.stage).toBe('done');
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

describe('toolsGained', () => {
  const tool = (x: number) => {
    const points = [
      { x, y: 0 },
      { x: x + 5, y: 0 },
      { x: x + 5, y: 5 },
      { x, y: 5 },
    ];
    return { imagePoints: points, outputPoints: points };
  };
  const withTools = (count: number): SceneTrace => ({
    ...trace(),
    shapes: Array.from({ length: count }, (_, i) => tool(i * 10)),
  });

  it('counts the tools the server found beyond the device, or short of it', () => {
    expect(toolsGained(withTools(2), withTools(5), false)).toBe(3);
    expect(toolsGained(withTools(4), withTools(3), false)).toBe(-1);
  });

  it('has nothing to count before the server comes, or when it traced the photo alone', () => {
    const served = withTools(3);
    expect(toolsGained(withTools(2), null, false)).toBeNull();
    expect(toolsGained(served, served, false)).toBeNull();
  });
});
