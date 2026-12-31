import { abandon } from '@/shared/utils/abandon';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ImageDataLike,
  Point,
  SceneReference,
  SceneShape,
  SceneTrace,
  SceneTraceOptions,
} from '@/shared/scanTrace';
import {
  forgetModelAnswer,
  modelRefused,
  modelSceneFor,
  sharpenOnServer,
  visibleShapes,
} from './scanFlow';
import type { ServerStep, TraceBox } from './serverTrace';
import {
  activeRest,
  aiTraceOn,
  allowThisPhoto,
  checkServerTraceDoor,
  endThisPhoto,
  serverTraceAllowed,
  serverTraceResting,
  serverTraceUnasked,
  setRest,
  traceAnswer,
  useServerTrace,
} from './serverTraceConsent';
import type { TraceRest } from './serverTraceConsent';

/**
 * Where the server trace is, for the status line and the photo's live layer.
 * `off`: no server in play, nothing to show. `offer`: the reader has no
 * standing answer, so the status line offers the server. `device`: the server
 * found no tool, so the device's trace stands. `busy`: the server failed.
 * `resting`: the server takes no photo now, for the reason in `rest`.
 */
export type SharpenStage =
  | 'off'
  | 'offer'
  | 'sending'
  | 'starting'
  | 'finding'
  | 'found'
  | 'tracing'
  | 'done'
  | 'device'
  | 'busy'
  | 'resting';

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
  /** The device found no tool in the photo, so there is no trace of its own to keep. */
  readonly noTool: boolean;
  /** The reader let the server go for this photo, or its rest ended, and can ask for it after all. */
  readonly askable: boolean;
  /** Why the server takes no photo now, at the `resting` stage. */
  readonly rest: TraceRest | null;
  /** An AI model does the trace, at the reader's click, and not our GPU server. */
  readonly model: boolean;
  /** The credits that a yes to the offer spends, so the offer names them. */
  readonly price: number;
}

/** The reader's answer to the offer: Always, Just this one, or Not now. */
export type OfferAnswer = 'always' | 'once' | 'no';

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
  noTool: false,
  askable: false,
  rest: null,
  model: false,
  price: 0,
};

const LET_GO: SharpenState = { ...SHARPEN_OFF, askable: true };

const off = (): SharpenState => ({ ...SHARPEN_OFF, model: aiTraceOn() });
const letGo = (): SharpenState => ({ ...LET_GO, model: aiTraceOn() });

/**
 * The band of a photo with no trace under way: the AI trace's rest, which holds
 * its credit offer, else the button to ask again.
 */
function idle(input: SharpenInput): SharpenState {
  const rest = aiTraceOn() ? activeRest() : null;
  return rest !== null && rest.reason !== 'unavailable'
    ? { ...off(), stage: 'resting', rest, noTool: input.hints.length === 0 }
    : letGo();
}

const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * How many more tools the server's trace holds than the device's, as the tool
 * list counts them; null before the server's comes, or when it traced the
 * photo alone.
 */
export function toolsGained(
  device: SceneTrace | null,
  served: SceneTrace | null,
  keepHoles: boolean
): number | null {
  if (!device || !served || device === served) return null;
  const count = (trace: SceneTrace) => visibleShapes(trace.shapes, keepHoles, trace.units).length;
  return count(served) - count(device);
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

type Settle = (scene: SceneTrace | null, resting?: boolean) => void;

/**
 * The server's sharper trace of a photo the device already traced, run beside
 * it so the reader never waits: `start` it once the device's scene shows, and
 * read `state` as the server works. Without a standing answer, `start` offers
 * the server instead, and `answerOffer` runs it or lets it go. `keep` stops
 * a run for the device's trace, which for a reader without a standing answer
 * is a Not now. `onSettled` hears the server's scene, or null when it has none
 * or the reader let it go, and whether the server rests. A new `start`, `reset` or `restore` drops the run
 * before it, which then settles never. `reset` also ends a one-photo yes, as a
 * new photo comes. `ask` takes back a Not now: it offers the server again, or
 * runs it for a reader who said Always.
 */
export function useServerSharpen(): {
  readonly state: SharpenState;
  readonly start: (input: SharpenInput, onSettled?: Settle) => void;
  readonly reset: () => void;
  readonly restore: (scene: SceneTrace) => void;
  readonly answerOffer: (answer: OfferAnswer) => void;
  readonly keep: () => void;
  readonly retry: () => void;
  /** `price`: the credits that the button named, for an AI trace past the free ones. */
  readonly ask: (price?: number) => void;
} {
  const [state, setState] = useState<SharpenState>(SHARPEN_OFF);
  const run = useRef<AbortController | null>(null);
  // The input that the offer waits to send, and the last one sent, for Try again.
  const offered = useRef<{
    input: SharpenInput;
    onSettled?: Settle;
    model: boolean;
    credits?: number;
  } | null>(null);
  const last = useRef<{ input: SharpenInput; onSettled?: Settle; model: boolean } | null>(null);
  // An AI trace that the reader clicked for is under way. It used a question, so a new search
  // does not stop it.
  const paid = useRef(false);
  // Not now holds for the photo's later searches too.
  const notNow = useRef(false);

  const reset = useCallback(() => {
    abandon(run.current);
    paid.current = false;
    run.current = null;
    offered.current = null;
    notNow.current = false;
    endThisPhoto();
    setState(SHARPEN_OFF);
  }, []);

  // An undo that brings back a search with its server trace: the run under way
  // was for the undone search, and the status line shows the trace again.
  const restore = useCallback((scene: SceneTrace) => {
    abandon(run.current);
    paid.current = false;
    run.current = null;
    offered.current = null;
    setState({ ...off(), stage: 'done', scene });
  }, []);

  const start = useCallback(
    (input: SharpenInput, onSettled?: Settle, asked = false, credits = 0) => {
      if (paid.current && !asked && aiTraceOn()) {
        // Its answer is made into the scene of this newer search when it comes.
        last.current = { input, onSettled, model: true };
        return;
      }
      abandon(run.current);
      paid.current = false;
      const controller = new AbortController();
      run.current = controller;
      offered.current = null;
      last.current = { input, onSettled, model: aiTraceOn() };
      const stopped = () => controller.signal.aborted;
      setState(SHARPEN_OFF);
      void (async () => {
        if (aiTraceOn() && !asked) {
          const noTool = input.hints.length === 0;
          // Never, said since the trace, also ends the use of the answer that the photo has.
          const never = traceAnswer() === 'declined';
          if (never) forgetModelAnswer(input);
          const kept = never ? null : modelSceneFor(input);
          if (kept !== null) {
            const found = kept === 'none' ? null : kept;
            setState({ ...off(), stage: found ? 'done' : 'device', scene: found, noTool });
            onSettled?.(found);
            return;
          }
          const rest = await serverTraceResting();
          if (stopped()) return;
          if (rest) {
            setState({ ...off(), stage: 'resting', rest, noTool });
            onSettled?.(null, true);
            return;
          }
          const open =
            useServerTrace.getState().answer !== 'declined' && (await checkServerTraceDoor());
          if (stopped()) return;
          if (open) setState({ ...letGo(), noTool });
          // With no tool of the device's own, the photo waits for the reader's click.
          if (!open || !noTool) onSettled?.(null);
          return;
        }
        if (!(await serverTraceAllowed(credits))) {
          if (stopped()) return;
          const rest = await serverTraceResting();
          if (stopped()) return;
          // In place of the offer too: it must not ask to send a photo that cannot go.
          if (rest && (useServerTrace.getState().answer === 'allowed' || !notNow.current)) {
            setState({ ...off(), stage: 'resting', rest, noTool: input.hints.length === 0 });
            onSettled?.(null, true);
            return;
          }
          if (!notNow.current && (await serverTraceUnasked())) {
            if (stopped()) return;
            offered.current = { input, onSettled, model: aiTraceOn() };
            setState({ ...off(), stage: 'offer', noTool: input.hints.length === 0 });
          } else if (!stopped()) {
            // Never asks for nothing, so only a Not now can be taken back.
            if (notNow.current && useServerTrace.getState().answer === null) setState(letGo());
            onSettled?.(null);
          }
          return;
        }
        if (stopped()) return;
        const onStep = (step: ServerStep) => {
          if (!stopped()) setState((s) => next(s, step));
        };
        setState({ ...off(), stage: 'sending', noTool: input.hints.length === 0 });
        paid.current = asked && aiTraceOn();
        const result = await sharpenOnServer(
          input,
          onStep,
          controller.signal,
          asked,
          () => last.current?.input ?? input,
          credits
        );
        if (stopped()) return;
        paid.current = false;
        const settle = last.current?.onSettled ?? onSettled;
        // A refused token says why. A server that does not answer fails this photo, with Try again.
        const rest = result === null ? activeRest() : null;
        // A paid trace went past the rest that holds, so only a refusal makes that rest its reason.
        const resting =
          rest !== null &&
          rest.reason !== 'unavailable' &&
          (credits === 0 || modelRefused(input.canvas));
        setState((s) =>
          result === 'none'
            ? { ...s, stage: 'device' }
            : result
              ? { ...s, stage: 'done', scene: result }
              : resting
                ? { ...s, stage: 'resting', rest }
                : { ...s, stage: 'busy' }
        );
        // A trace that the reader asked for and that failed keeps its band, with Try again, also
        // on a photo with no tool of the device's.
        if (resting || (result === null && asked && aiTraceOn())) settle?.(null, true);
        else settle?.(result === 'none' ? null : result);
      })();
    },
    []
  );

  const answerOffer = useCallback(
    (answer: OfferAnswer) => {
      const offer = offered.current;
      offered.current = null;
      if (!offer) return;
      if (offer.model !== aiTraceOn()) {
        // The Labs switch changed under the question, and a yes to one trace is none to the other.
        start(offer.input, offer.onSettled);
        return;
      }
      if (answer === 'no') {
        notNow.current = true;
        setState(idle(offer.input));
        offer.onSettled?.(null);
        return;
      }
      if (answer === 'always') useServerTrace.getState().setAnswer('allowed');
      else allowThisPhoto();
      start(offer.input, offer.onSettled, true, offer.credits ?? 0);
    },
    [start]
  );

  const keep = useCallback(() => {
    const kept = last.current;
    if (kept) forgetModelAnswer(kept.input);
    abandon(run.current);
    paid.current = false;
    run.current = null;
    offered.current = null;
    notNow.current = true;
    endThisPhoto();
    setState(
      kept && useServerTrace.getState().answer !== 'declined' ? idle(kept.input) : SHARPEN_OFF
    );
    kept?.onSettled?.(null);
  }, []);

  // Try again sends past this tab's own rest; the server's rests still hold.
  const retry = useCallback(() => {
    if (!last.current) return;
    if (last.current.model !== aiTraceOn()) {
      start(last.current.input, last.current.onSettled);
      return;
    }
    if (activeRest()?.reason === 'unavailable') setRest(null);
    start(last.current.input, last.current.onSettled, true);
  }, [start]);

  const ask = useCallback(
    (price?: number) => {
      const again = last.current;
      const { answer } = useServerTrace.getState();
      if (!again || answer === 'declined') return;
      if (again.model !== aiTraceOn()) {
        // The button named the other trace.
        start(again.input, again.onSettled);
        return;
      }
      const rest = activeRest();
      const credits = again.model && typeof price === 'number' && price > 0 ? price : 0;
      // Only a credit that the account has goes past the AI trace's rest.
      if (again.model && rest !== null && (credits === 0 || (rest.pay?.left ?? 0) < credits)) {
        setState(idle(again.input));
        return;
      }
      notNow.current = false;
      if (answer === 'allowed') {
        start(again.input, again.onSettled, true, credits);
        return;
      }
      abandon(run.current);
      run.current = null;
      offered.current = { ...again, credits };
      setState({
        ...off(),
        stage: 'offer',
        noTool: again.input.hints.length === 0,
        price: credits,
      });
    },
    [start]
  );

  // A rest ends at its own time, and then the band offers the server again.
  const restEnds = state.stage === 'resting' ? (state.rest?.until ?? null) : null;
  useEffect(() => {
    if (restEnds === null) return;
    const wait = restEnds - Date.now();
    // A longer delay overflows setTimeout, which then fires at once.
    if (wait > MAX_TIMER_MS) return;
    const timer = setTimeout(
      () => setState((s) => (s.stage === 'resting' ? letGo() : s)),
      Math.max(0, wait)
    );
    return () => clearTimeout(timer);
  }, [restEnds]);

  useEffect(
    () => () => {
      abandon(run.current);
      endThisPhoto();
    },
    []
  );

  return { state, start, reset, restore, answerOffer, keep, retry, ask };
}
