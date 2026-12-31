import {
  withCardSize,
  withReference,
  type ImageDataLike,
  type Point,
  type SceneReference,
  type SceneTrace,
  type SceneTraceOptions,
} from '@/shared/scanTrace';
import type { CardSizeMm } from '../../cardSize';
import { withPaperChosen, type PaperChoice } from '../../paperChoice';
import type { SharpenInput } from '../../useServerSharpen';

/**
 * What the undone step did: `edit`, a tap or a removal; `sheet`, a new size
 * for the same sheet; `scale`, a scale the reader set from a tool's length;
 * `search`, a new place to look for the tools, which started a new server run.
 */
export type UndoStep = 'edit' | 'sheet' | 'scale' | 'search';

/** What an undo puts back. */
export interface ReviewSnapshot {
  readonly step: UndoStep;
  readonly scene: SceneTrace;
  readonly paper: PaperChoice | null;
  readonly fromServer: boolean;
  readonly device: SceneTrace;
  readonly served: SceneTrace | null;
  readonly parked: SceneTrace | null;
  readonly chosen: boolean;
  readonly notCard: readonly (readonly Point[])[];
  readonly scale: SceneReference | null;
}

export interface ReviewState {
  readonly canvas: HTMLCanvasElement;
  readonly image: ImageDataLike;
  readonly scene: SceneTrace;
  /** The device's trace of the search: the server's takes its place while it is still shown. */
  readonly device: SceneTrace;
  /** The server's trace of the search, once it comes. */
  readonly served: SceneTrace | null;
  /** The scene shown starts from the server's trace, not the device's. */
  readonly fromServer: boolean;
  /**
   * The other side's trace, with the reader's edits to it: the server's while
   * the device's shows, and the device's while the server's shows. Null until
   * the server's comes.
   */
  readonly parked: SceneTrace | null;
  /** The reader picked the side on screen, so a server trace that comes later waits on the other side. */
  readonly chosen: boolean;
  /** The corners of each card the reader said is something else; every search of this photo passes over them. */
  readonly notCard: readonly (readonly Point[])[];
  /**
   * A scale the reader set from a tool's length, in place of the photo's own.
   * It sizes whichever trace shows, a server trace that comes later too, and
   * a new search drops it.
   */
  readonly scale: SceneReference | null;
  /** The scene before the last tap or removal, so a model that grabbed too much can be undone. */
  readonly previous: ReviewSnapshot | null;
  readonly photoUrl: string;
  /** False when the model could not run, so tapping the photo does nothing. */
  readonly canRefine: boolean;
  readonly resegmenting: boolean;
  readonly sending: boolean;
}

export type Review = { readonly kind: 'review' } & ReviewState;

/** A decoded photo, with the URL that shows it. */
export interface ScanPhotoData {
  readonly canvas: HTMLCanvasElement;
  readonly image: ImageDataLike;
  readonly photoUrl: string;
}

export type Status =
  | { readonly kind: 'capture' }
  // The photo shows from the file, before the app can read it.
  | {
      readonly kind: 'processing';
      readonly photoUrl: string;
      readonly stage: 'reading' | 'finding';
    }
  // The device found no tool, so the server traces the photo while it shows.
  | ({ readonly kind: 'serverOnly' } & ScanPhotoData)
  | Review
  | { readonly kind: 'sent'; readonly count: number }
  | { readonly kind: 'finished' }
  | { readonly kind: 'error'; readonly messageKey: string };

/** A redraw or an upload is under way, so the outlines must hold still. */
export const busy = (review: ReviewState): boolean => review.resegmenting || review.sending;

export const snapshotOf = (
  review: ReviewState,
  paper: PaperChoice | null,
  step: UndoStep = 'edit'
): ReviewSnapshot => ({
  step,
  scene: review.scene,
  paper,
  fromServer: review.fromServer,
  device: review.device,
  served: review.served,
  parked: review.parked,
  chosen: review.chosen,
  notCard: review.notCard,
  scale: review.scale,
});

/** The other side on screen, and the one on screen parked with its edits. */
function swapped<T extends ReviewState>(review: T): T {
  return review.parked
    ? { ...review, scene: review.parked, parked: review.scene, fromServer: !review.fromServer }
    : review;
}

/**
 * The server's trace takes the device's place while the reader has neither
 * changed the device's nor picked a side.
 */
const serverTakesOver = (review: ReviewState): boolean =>
  review.served !== null &&
  !review.fromServer &&
  !review.chosen &&
  review.scene === review.device &&
  review.parked === review.served;

/** The review with its redraw or upload over: a server trace that waited on it takes its place now. */
export function idle(review: Review): Review {
  const done = { ...review, resegmenting: false, sending: false };
  return serverTakesOver(done) ? swapped(done) : done;
}

/** The other side's trace on screen, for the reader to edit and send; the one it replaces keeps its edits. */
export function switchSide(review: Review): Review {
  return review.parked && !busy(review) ? { ...swapped(review), chosen: true } : review;
}

/**
 * The review an undo puts back; `options` are those of the sheet it goes back
 * to. An edit gives back its side's trace, and the other side stays as it is
 * now, as the server's may have come after the edit. A sheet size goes back
 * on every trace, a late server trace too. A search gives back its own traces.
 */
export function undone(
  review: Review,
  previous: ReviewSnapshot,
  options: SceneTraceOptions
): Review {
  switch (previous.step) {
    case 'edit':
      return {
        ...review,
        scene: previous.scene,
        fromServer: previous.fromServer,
        parked: review.fromServer === previous.fromServer ? review.parked : review.scene,
        previous: null,
      };
    case 'sheet':
      return { ...withSheetResized(review, options), previous: null };
    case 'scale':
      return { ...review, scale: previous.scale, previous: null };
    case 'search':
      return {
        ...review,
        scene: previous.scene,
        fromServer: previous.fromServer,
        device: previous.device,
        served: previous.served,
        parked: previous.parked,
        chosen: previous.chosen,
        notCard: previous.notCard,
        scale: previous.scale,
        previous: null,
      };
  }
}

/** What an undo does to the server run. */
export type UndoRun =
  | { readonly kind: 'keep' }
  | { readonly kind: 'restore'; readonly scene: SceneTrace }
  | { readonly kind: 'start'; readonly input: SharpenInput };

/**
 * An edit or a sheet size keeps the run. The run for an undone search has
 * nothing to sharpen, so it drops: the search it goes back to shows its server
 * trace again, or gets its own run again when that trace had not come.
 */
export function runAfterUndo(
  previous: ReviewSnapshot,
  back: Review,
  options: SceneTraceOptions
): UndoRun {
  if (previous.step !== 'search') return { kind: 'keep' };
  if (back.served) return { kind: 'restore', scene: back.served };
  const { canvas, image, device } = back;
  const foundByItself = previous.paper !== 'off';
  const hints = device.shapes;
  return {
    kind: 'start',
    input: { canvas, image, hints, reference: device.reference, foundByItself, options },
  };
}

/** The review with a new search's trace on screen: the server has none of it yet, and no side is picked. */
export const withSearch = (
  review: Review,
  scene: SceneTrace,
  canRefine: boolean,
  previous: ReviewSnapshot
): Review => ({
  ...review,
  scene,
  device: scene,
  served: null,
  parked: null,
  chosen: false,
  fromServer: false,
  scale: null,
  canRefine,
  previous,
  resegmenting: false,
});

/** A new search's trace, to review while the server traces the same photo. */
export const reviewOf = (photo: ScanPhotoData, scene: SceneTrace, canRefine: boolean): Review => ({
  kind: 'review',
  canvas: photo.canvas,
  image: photo.image,
  photoUrl: photo.photoUrl,
  scene,
  device: scene,
  served: null,
  fromServer: false,
  parked: null,
  chosen: false,
  notCard: [],
  scale: null,
  previous: null,
  canRefine,
  resegmenting: false,
  sending: false,
});

/**
 * The status once the server settles. Its trace takes the device's place while
 * the reader has not changed that or picked a side, and waits on the other
 * side once they have. A photo only the server traced shows its trace, or the
 * no-tool error. While the server rests, that photo stays, so its band says why.
 */
export function withServed(status: Status, served: SceneTrace | null, resting = false): Status {
  if (status.kind === 'serverOnly') {
    if (served) return { ...reviewOf(status, served, true), served, fromServer: true };
    return resting ? status : { kind: 'error', messageKey: 'scan.error.noObject' };
  }
  if (status.kind !== 'review' || !served) return status;
  // Only a run for the search on screen settles, and a search starts on the device's side.
  if (status.fromServer) return { ...status, served };
  const waiting = { ...status, served, parked: served };
  return serverTakesOver(waiting) && !busy(waiting) ? swapped(waiting) : waiting;
}

/**
 * The server's trace sized by the sheet the reader chose last, when it went up
 * before that choice: the run kept the size it started with.
 */
export function servedOnSheet(
  status: Status,
  served: SceneTrace | null,
  sheet: SceneTraceOptions | null
): SceneTrace | null {
  return served && sheet && status.kind === 'review'
    ? withPaperChosen(served, status.image, sheet)
    : served;
}

/** The review with its sheet's size changed, every trace with it, an untouched one still untouched. */
export function withSheetResized(review: Review, options: SceneTraceOptions): Review {
  const resized = withPaperChosen(review.scene, review.image, options);
  // The sheet is found once, and sizes every trace.
  const along = (other: SceneTrace) =>
    other === review.scene ? resized : withReference(other, resized.reference, options);
  const device = along(review.device);
  const served = review.served && along(review.served);
  // A side the reader left untouched is still the same trace as its original.
  const parked =
    review.parked === review.served
      ? served
      : review.parked === review.device
        ? device
        : review.parked && along(review.parked);
  return { ...review, scene: resized, device, served, parked };
}

/**
 * The scene as the reader sees and sends it: sized by the scale they set from a
 * tool's length, or else by the card size they gave. Both apply at the point of
 * use, so the traced outlines never change shape.
 */
export function shownScene(review: ReviewState, cardSize: CardSizeMm): SceneTrace {
  return review.scale
    ? withReference(review.scene, review.scale)
    : withCardSize(review.scene, cardSize.longMm, cardSize.shortMm);
}
