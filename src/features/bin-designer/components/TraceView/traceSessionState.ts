import {
  withReference,
  type ImageDataLike,
  type Point,
  type SceneReference,
  type SceneTrace,
  type SceneTraceOptions,
} from '@/shared/scanTrace';
import type { PaperChoice } from '@/shared/scanReview';

export interface TracePhoto {
  /** The decoded, downscaled photo: the model's input and the tracer's frame. */
  readonly canvas: HTMLCanvasElement;
  readonly image: ImageDataLike;
  readonly url: string;
}

/**
 * What the undone step did: `edit`, a tap, a removal or a new sensitivity;
 * `scale`, a scale set in place; `search`, a new place to look for the tools,
 * which started a new server run.
 */
export type UndoStep = 'edit' | 'scale' | 'search';

/** What an undo puts back: the outlines and the settings they were traced with. */
export interface Snapshot {
  readonly step: UndoStep;
  readonly scene: SceneTrace;
  readonly auto: SceneReference | null;
  readonly manual: boolean;
  readonly region: readonly Point[] | null;
  readonly sensitivity: number;
  readonly paper: PaperChoice | null;
  readonly notCard: readonly (readonly Point[])[];
  readonly fromServer: boolean;
  readonly device: SceneTrace | null;
  readonly served: SceneTrace | null;
  readonly parked: SceneTrace | null;
  readonly chosen: boolean;
}

export interface Session {
  readonly photo: TracePhoto | null;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly scene: SceneTrace | null;
  /** The state before the last change, so a bad redraw can be undone. */
  readonly previous: Snapshot | null;
  readonly canRefine: boolean;
  /** A trace or redraw is under way, so the outlines must hold still. */
  readonly working: boolean;
  /** The photo's own reference, kept while one the user set stands in for it. */
  readonly auto: SceneReference | null;
  /** The scene's reference is one the user set, so a tap must not re-solve it. */
  readonly manual: boolean;
  readonly region: readonly Point[] | null;
  readonly sensitivity: number;
  /** The user's word on the sheet under the tools; null until they give one. */
  readonly paper: PaperChoice | null;
  /** The corners of each card the reader said is something else; every search of this photo passes over them. */
  readonly notCard: readonly (readonly Point[])[];
  /** The device's trace of the search: the server's takes its place while it is still shown. */
  readonly device: SceneTrace | null;
  /** The server's trace of the search, once it comes. */
  readonly served: SceneTrace | null;
  /** The scene shown starts from the server's trace, not the device's. */
  readonly fromServer: boolean;
  /**
   * The other side's trace, with the reader's edits to it: the server's while
   * the device's shows, and the device's while the server's shows.
   */
  readonly parked: SceneTrace | null;
  /** The reader picked the side on screen, so a server trace that comes later waits on the other side. */
  readonly chosen: boolean;
}

export const START: Session = {
  photo: null,
  loading: false,
  failed: false,
  scene: null,
  previous: null,
  canRefine: true,
  working: false,
  auto: null,
  manual: false,
  region: null,
  sensitivity: 0,
  paper: null,
  notCard: [],
  device: null,
  served: null,
  fromServer: false,
  parked: null,
  chosen: false,
};

export const snapshot = (s: Session, step: UndoStep = 'edit'): Snapshot | null =>
  s.scene
    ? {
        step,
        scene: s.scene,
        auto: s.auto,
        manual: s.manual,
        region: s.region,
        sensitivity: s.sensitivity,
        paper: s.paper,
        notCard: s.notCard,
        fromServer: s.fromServer,
        device: s.device,
        served: s.served,
        parked: s.parked,
        chosen: s.chosen,
      }
    : null;

/** The other side on screen, and the one on screen parked with its edits. */
export const swapped = (s: Session): Session =>
  s.parked ? { ...s, scene: s.parked, parked: s.scene, fromServer: !s.fromServer } : s;

/** The server's trace takes the device's place while the reader has neither changed the device's nor picked a side. */
export const serverTakesOver = (s: Session): boolean =>
  s.served !== null && !s.fromServer && !s.chosen && s.scene === s.device && s.parked === s.served;

/** The session with its redraw over: a server trace that waited on it takes its place now. */
export const settled = (s: Session): Session => {
  const done = { ...s, working: false };
  return serverTakesOver(done) ? swapped(done) : done;
};

/**
 * The session an undo puts back; `options` are those it goes back to. An edit
 * gives back its side's trace, and the other side stays as it is now, as the
 * server's may have come after it. A scale gives its own back, and sizes a
 * server trace that came after it by the old scale. A search gives back its
 * own traces.
 */
export function undone(s: Session, previous: Snapshot, options: SceneTraceOptions): Session {
  const { step, ...settings } = previous;
  const back = { ...s, ...settings, previous: null };
  switch (step) {
    case 'edit':
      return {
        ...back,
        device: s.device,
        served: s.served,
        parked: s.fromServer === settings.fromServer ? s.parked : s.scene,
        chosen: s.chosen,
      };
    case 'scale': {
      const served =
        settings.served ?? (s.served && withReference(s.served, settings.scene.reference, options));
      return { ...back, served, parked: settings.parked ?? served };
    }
    case 'search':
      return back;
  }
}

/** The traces off screen, sized as the one on screen; a side left untouched stays its original. */
export function sizedAlong(
  s: Session,
  along: (trace: SceneTrace | null) => SceneTrace | null
): Pick<Session, 'device' | 'served' | 'parked'> {
  const device = along(s.device);
  const served = along(s.served);
  const parked = s.parked === s.served ? served : s.parked === s.device ? device : along(s.parked);
  return { device, served, parked };
}

/** A scene with no tools yet, sized by `reference`, for a tap to add to. */
export function emptyScene(
  reference: SceneReference | null,
  options: SceneTraceOptions
): SceneTrace {
  const blank = { shapes: [], units: 'px', card: null, grid: null, reference: null } as const;
  return withReference(blank, reference, options);
}

/** Marked paper is where the tools are looked for, so it changes what a trace finds. */
export const searchesPaper = (reference: SceneReference | null): boolean =>
  reference?.kind === 'paper';
