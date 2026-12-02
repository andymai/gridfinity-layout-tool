import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ImageDataLike,
  Point,
  SceneReference,
  SceneShape,
  SceneTrace,
  SceneTraceOptions,
} from '@/shared/scanTrace';
import { sharpenOnServer } from './scanFlow';
import type { ServerStep, TraceBox } from './serverTrace';
import { serverTraceAllowed } from './serverTraceConsent';

/**
 * Where the server trace is, for the status line and the photo's live layer.
 * `off`: no server in play, nothing to show. `device`: the server found no
 * tool, so the device's trace stands. `busy`: the server failed.
 */
export type SharpenStage =
  | 'off'
  | 'sending'
  | 'starting'
  | 'finding'
  | 'found'
  | 'tracing'
  | 'done'
  | 'device'
  | 'busy';

export interface SharpenState {
  readonly stage: SharpenStage;
  /** Share of the photo sent, 0 to 100. */
  readonly percent: number;
  /** When the wait for a GPU began, for the seconds counter. */
  readonly waitingSince: number | null;
  /** The boxes the server traces, in the canvas's pixels. */
  readonly boxes: readonly TraceBox[];
  /** The box being traced now, 0-based. */
  readonly tracing: number;
  /** Each box's outline as it comes, in the canvas's pixels; null for a box that held no tool. */
  readonly outlines: readonly (readonly Point[] | null)[];
  /** The scene the server traced, once it is done. */
  readonly scene: SceneTrace | null;
}

export interface SharpenInput {
  readonly canvas: HTMLCanvasElement;
  readonly image: ImageDataLike;
  /** The device trace's tools, sent as hints. */
  readonly hints: readonly SceneShape[];
  readonly reference: SceneReference | null;
  /** The reference was found in the photo, not set by the reader, so the server's tools may overrule it. */
  readonly foundByItself: boolean;
  readonly options: SceneTraceOptions;
}

export const SHARPEN_OFF: SharpenState = {
  stage: 'off',
  percent: 0,
  waitingSince: null,
  boxes: [],
  tracing: 0,
  outlines: [],
  scene: null,
};

/**
 * The trace Compare shows: the device's beside the server's, or the server's
 * once the reader changed the trace. Null until the server's comes, and when
 * it would show the trace already on screen.
 */
export function comparedTrace(trace: {
  readonly scene: SceneTrace | null;
  readonly device: SceneTrace | null;
  readonly served: SceneTrace | null;
}): SceneTrace | null {
  const { scene, device, served } = trace;
  if (!served) return null;
  const other = scene === served ? device : served;
  return other === scene ? null : other;
}

function next(state: SharpenState, step: ServerStep): SharpenState {
  switch (step.kind) {
    case 'sending':
      return { ...state, stage: 'sending', percent: Math.round(step.fraction * 100) };
    case 'starting':
      return { ...state, stage: 'starting', percent: 100, waitingSince: Date.now() };
    case 'finding':
      return { ...state, stage: 'finding', waitingSince: null };
    case 'found':
      return { ...state, stage: 'found', boxes: step.boxes, tracing: 0 };
    case 'traced': {
      const outlines = [...state.outlines];
      outlines[step.index] = step.outline;
      const tracing = step.index + 1;
      return { ...state, stage: tracing < step.count ? 'tracing' : state.stage, tracing, outlines };
    }
  }
}

/**
 * The server's sharper trace of a photo the device already traced, run beside
 * it so the reader never waits: `start` it once the device's scene shows, and
 * read `state` as the server works. `onSettled` hears the server's scene, or
 * null when it has none. A new `start`, `reset` or `restore` drops the run
 * before it, which then settles never.
 */
export function useServerSharpen(): {
  readonly state: SharpenState;
  readonly start: (input: SharpenInput, onSettled?: (scene: SceneTrace | null) => void) => void;
  readonly reset: () => void;
  readonly restore: (scene: SceneTrace) => void;
} {
  const [state, setState] = useState<SharpenState>(SHARPEN_OFF);
  const run = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    run.current?.abort();
    run.current = null;
    setState(SHARPEN_OFF);
  }, []);

  // An undo that brings back a search with its server trace: the run under way
  // was for the undone search, and the status line shows the trace again.
  const restore = useCallback((scene: SceneTrace) => {
    run.current?.abort();
    run.current = null;
    setState({ ...SHARPEN_OFF, stage: 'done', scene });
  }, []);

  const start = useCallback(
    (input: SharpenInput, onSettled?: (scene: SceneTrace | null) => void) => {
      run.current?.abort();
      const controller = new AbortController();
      run.current = controller;
      const stopped = () => controller.signal.aborted;
      setState(SHARPEN_OFF);
      void (async () => {
        if (!(await serverTraceAllowed()) || stopped()) return;
        const onStep = (step: ServerStep) => {
          if (!stopped()) setState((s) => next(s, step));
        };
        setState({ ...SHARPEN_OFF, stage: 'sending' });
        const result = await sharpenOnServer(input, onStep, controller.signal);
        if (stopped()) return;
        setState((s) =>
          result === 'none'
            ? { ...s, stage: 'device' }
            : result
              ? { ...s, stage: 'done', scene: result }
              : { ...s, stage: 'busy' }
        );
        onSettled?.(result === 'none' ? null : result);
      })();
    },
    []
  );

  useEffect(() => () => run.current?.abort(), []);

  return { state, start, reset, restore };
}
