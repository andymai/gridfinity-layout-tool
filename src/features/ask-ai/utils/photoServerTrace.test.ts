import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharpenForQuestion } from '@/shared/scanReview/scanFlow';
import {
  aiTraceOn,
  allowThisPhoto,
  checkServerTraceDoor,
  endThisPhoto,
  useServerTrace,
} from '@/shared/scanReview/serverTraceConsent';
import * as consentModule from '@/shared/scanReview/serverTraceConsent';
import { detectReference } from '@/shared/scanTrace';
import type { ImageDataLike, Point, SceneReference, SceneTrace } from '@/shared/scanTrace';
import { sharpened } from './photoServerTrace';

vi.mock(import('@/shared/scanReview/scanFlow'), async (original) => ({
  ...(await original()),
  sharpenForQuestion: vi.fn(),
}));
vi.mock(import('@/shared/scanReview/serverTraceConsent'), async (original) => ({
  ...(await original()),
  checkServerTraceDoor: vi.fn(),
  aiTraceOn: vi.fn(() => false),
}));
vi.mock(import('@/shared/scanTrace'), async (original) => ({
  ...(await original()),
  detectReference: vi.fn(),
}));

const corners = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
] as [Point, Point, Point, Point];
const PAPER: SceneReference = { kind: 'paper', paper: { corners, widthMm: 297, heightMm: 210 } };
const scene = (reference: SceneReference | null, sides = 4): SceneTrace => ({
  shapes: [{ imagePoints: corners.slice(0, sides), outputPoints: corners.slice(0, sides) }],
  units: reference === null ? 'px' : 'mm',
  card: null,
  grid: null,
  reference,
});
const canvas = { width: 1000, height: 500 } as HTMLCanvasElement;
const image = { width: 1000, height: 500, data: new Uint8ClampedArray(0) } as ImageDataLike;
const options = { widthMm: 85.6, heightMm: 54 };
const device = scene(PAPER);
const server = scene(PAPER, 3);

describe('sharpened with the AI trace', () => {
  const question = { photo: 'QVNLRUQ=', ticket: { turn: 'turn-1' } };
  const ask = (found: SceneTrace | null = device, sent: typeof question | undefined = question) =>
    sharpened(canvas, image, found, options, undefined, sent);

  beforeEach(() => {
    vi.mocked(aiTraceOn).mockReturnValue(true);
    vi.mocked(checkServerTraceDoor).mockReset().mockResolvedValue(true);
    vi.mocked(sharpenForQuestion).mockReset().mockResolvedValue(server);
    vi.mocked(detectReference).mockReset().mockReturnValue(null);
    useServerTrace.setState({ answer: 'allowed', rest: null });
  });
  afterEach(() => {
    vi.mocked(aiTraceOn).mockReturnValue(false);
    endThisPhoto();
    useServerTrace.setState({ answer: null, rest: null });
  });

  it('sends nothing, and says nothing of the AI trace, while it is off in Labs', async () => {
    vi.mocked(aiTraceOn).mockReturnValue(false);
    for (const answer of ['allowed', null] as const) {
      useServerTrace.setState({ answer });
      expect(await ask()).toEqual({ scene: device });
    }
    expect(await ask(null)).toEqual({ scene: null });
    expect(checkServerTraceDoor).not.toHaveBeenCalled();
    expect(sharpenForQuestion).not.toHaveBeenCalled();
    expect(detectReference).not.toHaveBeenCalled();
  });

  it('does not ask if the site traces for a reader who said Never', async () => {
    useServerTrace.setState({ answer: 'declined' });
    expect(await ask()).toEqual({ scene: device });
    expect(checkServerTraceDoor).not.toHaveBeenCalled();
  });

  it('lets the model look where the device found no tool, with the scale that the photo shows', async () => {
    vi.mocked(detectReference).mockReturnValue(PAPER);

    expect(await ask(null)).toEqual({ scene: server, server: 'used', by: 'model' });
    expect(detectReference).toHaveBeenCalledWith(image, options);
    expect(vi.mocked(sharpenForQuestion).mock.calls[0][0]).toMatchObject({
      hints: [],
      reference: PAPER,
    });

    vi.mocked(sharpenForQuestion).mockResolvedValue('none');
    expect(await ask(null)).toEqual({ scene: null, server: 'noTool', by: 'model' });
  });

  it('traces the photo of the question with the model for a reader who said Always', async () => {
    expect(await ask()).toEqual({ scene: server, server: 'used', by: 'model' });
    expect(vi.mocked(sharpenForQuestion).mock.calls[0].slice(0, 2)).toEqual([
      { canvas, image, hints: device.shapes, reference: PAPER, foundByItself: true, options },
      question,
    ]);
  });

  it('keeps the trace of the device for a read with no ticket, and names no server', async () => {
    expect(await sharpened(canvas, image, device, options)).toEqual({ scene: device });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
    expect(checkServerTraceDoor).not.toHaveBeenCalled();
  });

  it('sends nothing for a reader who said Never, and for a site with no AI trace', async () => {
    useServerTrace.setState({ answer: 'declined' });
    expect(await ask()).toEqual({ scene: device });
    useServerTrace.setState({ answer: 'allowed' });
    vi.mocked(checkServerTraceDoor).mockResolvedValue(false);
    expect(await ask()).toEqual({ scene: device });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
  });

  it('sends nothing for a reader with no standing answer, and says that the trace is there', async () => {
    useServerTrace.setState({ answer: null });
    allowThisPhoto();
    expect(await ask()).toEqual({ scene: device, server: 'unasked', by: 'model' });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
  });

  it('keeps the trace of the device and says which, when the model gives none', async () => {
    vi.mocked(sharpenForQuestion).mockResolvedValue('none');
    expect(await ask()).toEqual({ scene: device, server: 'noTool', by: 'model' });
    vi.mocked(sharpenForQuestion).mockResolvedValue(null);
    expect(await ask()).toEqual({ scene: device, server: 'failed', by: 'model' });
    vi.mocked(sharpenForQuestion).mockRejectedValue(new Error('offline'));
    expect(await ask()).toEqual({ scene: device, server: 'failed', by: 'model' });
  });

  it('sends nothing when the reader says Never while the site answers whether it traces', async () => {
    vi.mocked(checkServerTraceDoor).mockImplementation(() => {
      useServerTrace.setState({ answer: 'declined' });
      return Promise.resolve(true);
    });
    expect(await ask()).toEqual({ scene: device });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
  });

  it('reads the answer for the trace that is on, after the Labs switch changed', async () => {
    const read = vi.spyOn(consentModule, 'traceAnswer').mockReturnValue(null);
    expect(await ask()).toEqual({ scene: device, server: 'unasked', by: 'model' });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('sends nothing when the Labs switch goes off while the site answers', async () => {
    vi.mocked(checkServerTraceDoor).mockImplementation(() => {
      vi.mocked(aiTraceOn).mockReturnValue(false);
      return Promise.resolve(true);
    });
    expect(await ask()).toEqual({ scene: device });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
  });

  it('sends nothing when the photo leaves the chat while the site answers', async () => {
    const gone = new AbortController();
    vi.mocked(checkServerTraceDoor).mockImplementation(() => {
      gone.abort();
      return Promise.resolve(true);
    });
    expect(await sharpened(canvas, image, device, options, gone.signal, question)).toEqual({
      scene: device,
    });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
  });

  it('stops the request when the photo leaves the chat, and when the model takes too long', async () => {
    vi.useFakeTimers();
    try {
      const stopped = async (end: (gone: AbortController) => Promise<void>): Promise<boolean> => {
        let signal: AbortSignal | undefined;
        vi.mocked(sharpenForQuestion).mockImplementation((_ask, _question, given) => {
          signal = given;
          return new Promise((resolve) => given?.addEventListener('abort', () => resolve(null)));
        });
        const gone = new AbortController();
        const read = sharpened(canvas, image, device, options, gone.signal, question);
        await vi.advanceTimersByTimeAsync(0);
        expect(signal?.aborted).toBe(false);
        await end(gone);
        await read;
        return signal?.aborted ?? false;
      };
      expect(
        await stopped((gone) => {
          gone.abort();
          return Promise.resolve();
        })
      ).toBe(true);
      expect(await stopped(() => vi.advanceTimersByTimeAsync(65_000).then(() => undefined))).toBe(
        true
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing of a model for a question that had its trace already', async () => {
    vi.mocked(sharpenForQuestion).mockResolvedValue('used');
    expect(await ask()).toEqual({ scene: device });
  });

  it('names no failure while the budget rests', async () => {
    vi.mocked(sharpenForQuestion).mockResolvedValue('resting');
    expect(await ask()).toEqual({ scene: device });
  });

  it('sends no photo that left the chat', async () => {
    const gone = new AbortController();
    gone.abort();
    expect(await sharpened(canvas, image, device, options, gone.signal, question)).toEqual({
      scene: device,
    });
    expect(sharpenForQuestion).not.toHaveBeenCalled();
  });
});
