import {
  withReference,
  type ImageDataLike,
  type SceneTrace,
  type SceneTraceOptions,
} from '@/shared/scanTrace';
import { withPaperChosen, type PaperChoice } from '../../paperChoice';
import type { SharpenInput } from '../../useServerSharpen';

/**
 * What the undone step did: `edit`, a tap or a removal; `sheet`, a new size
 * for the same sheet; `search`, a new place to look for the tools, which
 * started a new server run.
 */
export type UndoStep = 'edit' | 'sheet' | 'search';

/** What an undo puts back. */
export interface ReviewSnapshot {
  readonly step: UndoStep;
  readonly scene: SceneTrace;
  readonly paper: PaperChoice | null;
  readonly fromServer: boolean;
  readonly device: SceneTrace;
  readonly served: SceneTrace | null;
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
  | { readonly kind: 'processing' }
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
});

/** The review with its redraw or upload over: a server trace that waited on it takes its place now. */
export function idle(review: Review): Review {
  const done = { ...review, resegmenting: false, sending: false };
  return done.served && done.scene === done.device && done.served !== done.scene
    ? { ...done, scene: done.served, fromServer: true }
    : done;
}

/**
 * The review an undo puts back; `options` are those of the sheet it goes back
 * to. An edit gives back the trace, and the server's trace stays, as it may
 * have come after the edit. A sheet size goes back on every trace, a late
 * server trace too. A search gives back its own traces behind Compare.
 */
export function undone(
  review: Review,
  previous: ReviewSnapshot,
  options: SceneTraceOptions
): Review {
  switch (previous.step) {
    case 'edit':
      return { ...review, scene: previous.scene, fromServer: previous.fromServer, previous: null };
    case 'sheet':
      return { ...withSheetResized(review, options), previous: null };
    case 'search':
      return {
        ...review,
        scene: previous.scene,
        fromServer: previous.fromServer,
        device: previous.device,
        served: previous.served,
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
  previous: null,
  canRefine,
  resegmenting: false,
  sending: false,
});

/**
 * The status once the server settles. Its trace takes the device's place while
 * the reader has not changed that, and waits behind Compare once they have. A
 * photo only the server traced shows its trace, or the no-tool error.
 */
export function withServed(status: Status, served: SceneTrace | null): Status {
  if (status.kind === 'serverOnly') {
    return served
      ? { ...reviewOf(status, served, true), served, fromServer: true }
      : { kind: 'error', messageKey: 'scan.error.noObject' };
  }
  if (status.kind !== 'review' || !served) return status;
  return status.scene === status.device && !busy(status)
    ? { ...status, served, scene: served, fromServer: true }
    : { ...status, served };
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

/** The review with its sheet's size changed, Compare's traces with it, an untouched one still untouched. */
export function withSheetResized(review: Review, options: SceneTraceOptions): Review {
  const resized = withPaperChosen(review.scene, review.image, options);
  // The sheet is found once, and sizes every trace.
  const along = (other: SceneTrace) =>
    other === review.scene ? resized : withReference(other, resized.reference, options);
  return {
    ...review,
    scene: resized,
    device: along(review.device),
    served: review.served && along(review.served),
  };
}
