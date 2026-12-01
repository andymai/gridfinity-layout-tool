import type { ImageDataLike, SceneTrace, SceneTraceOptions } from '@/shared/scanTrace';
import { withPaperChosen, type PaperChoice } from '../../paperChoice';

/** What an undo puts back. */
export interface ReviewSnapshot {
  readonly scene: SceneTrace;
  readonly paper: PaperChoice | null;
  readonly fromServer: boolean;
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

export const snapshotOf = (review: ReviewState, paper: PaperChoice | null): ReviewSnapshot => ({
  scene: review.scene,
  paper,
  fromServer: review.fromServer,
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

/** The review with its sheet's size changed, Compare's traces with it, an untouched one still untouched. */
export function withSheetResized(review: Review, options: SceneTraceOptions): Review {
  const resized = withPaperChosen(review.scene, review.image, options);
  const along = (other: SceneTrace) =>
    other === review.scene ? resized : withPaperChosen(other, review.image, options);
  return {
    ...review,
    scene: resized,
    device: along(review.device),
    served: review.served && along(review.served),
  };
}
