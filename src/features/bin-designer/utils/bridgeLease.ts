/**
 * One holder at a time for the designer's generation bridge.
 *
 * A new request on the bridge cancels the one in flight, and a cancelled live
 * build leaves the designer's status at `generating`. So a preview build or a
 * background build (a picture, or a 3D model of the planner) sends only while
 * the live design is idle, only while it holds this lease, and only after it
 * checks for a live build again in the same tick as the send. Waiters are served
 * in the order preview, then the others, and in arrival order within each kind.
 *
 * The live build takes no lease. It always wins, and its request cancels a
 * holder's. A preview takes the lease from a 3D model, whose request its own
 * then cancels. A picture asks again after a cancel, a model does not.
 */

import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  previewBuilding,
  useDesignPreviewStore,
} from '@/features/bin-designer/store/designPreview';

export type BridgeLeaseKind = 'preview' | 'background' | 'model';

export interface BridgeLease {
  readonly release: () => void;
  /** False once a preview took the lease from a 3D model. */
  readonly held: () => boolean;
}

interface Waiter {
  readonly kind: BridgeLeaseKind;
  readonly grant: (lease: BridgeLease) => void;
}

let holder: { readonly kind: BridgeLeaseKind } | null = null;
let waiters: Waiter[] = [];
let liveSplitBuilds = 0;
let stopWatching: (() => void) | null = null;

/** True while the live design builds its mesh. */
export function liveGenerating(): boolean {
  return useDesignerStore.getState().generation.status === 'generating';
}

/**
 * True while the live design builds its mesh or cuts its split pieces. A
 * preview waits for both, because its own split would supersede the live one.
 */
export function liveBuilding(): boolean {
  return liveGenerating() || liveSplitBuilds > 0;
}

/**
 * Mark a live split-piece build in flight. A split preview supersedes the one
 * before it on the same bridge, so the live split must not be cut short.
 * Returns the call that ends the mark.
 */
export function markLiveSplitBuild(): () => void {
  liveSplitBuilds += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    liveSplitBuilds -= 1;
    grantNext();
  };
}

function nextWaiter(): Waiter | null {
  const preview = waiters.find((w) => w.kind === 'preview');
  if (preview) return liveBuilding() ? null : preview;
  // A preview between two turns holds no lease, so the background render
  // also waits for the preview's own status. A live split runs in its own
  // slot, which a background render does not touch, so it waits for that only
  // behind a preview.
  if (liveGenerating() || previewBuilding()) return null;
  return waiters[0] ?? null;
}

function grantNext(): void {
  const waiter = nextWaiter();
  if (!waiter) return;
  if (holder !== null && !(holder.kind === 'model' && waiter.kind === 'preview')) return;
  waiters = waiters.filter((w) => w !== waiter);
  const token = { kind: waiter.kind };
  holder = token;
  syncWatching();
  waiter.grant({
    held: () => holder === token,
    release: () => {
      if (holder !== token) return;
      holder = null;
      grantNext();
    },
  });
}

function syncWatching(): void {
  if (waiters.length > 0 && stopWatching === null) {
    const stopLive = useDesignerStore.subscribe(grantNext);
    const stopPreview = useDesignPreviewStore.subscribe(grantNext);
    stopWatching = () => {
      stopLive();
      stopPreview();
    };
  } else if (waiters.length === 0 && stopWatching !== null) {
    stopWatching();
    stopWatching = null;
  }
}

/**
 * The bridge, once it is this caller's turn; null when `signal` aborts or
 * `maxWaitMs` passes first. The bound covers a live status left at
 * `generating`, which would otherwise hold every waiter for good.
 */
export function acquireBridgeLease(
  kind: BridgeLeaseKind,
  signal?: AbortSignal,
  maxWaitMs?: number
): Promise<BridgeLease | null> {
  if (signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (lease: BridgeLease | null): void => {
      if (timer !== null) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(lease);
    };
    const waiter: Waiter = { kind, grant: finish };
    const leave = (): void => {
      waiters = waiters.filter((w) => w !== waiter);
      syncWatching();
      finish(null);
    };
    const onAbort = (): void => leave();
    signal?.addEventListener('abort', onAbort);
    if (maxWaitMs !== undefined) timer = setTimeout(leave, maxWaitMs);
    waiters.push(waiter);
    syncWatching();
    grantNext();
  });
}

/** @internal */
export function _resetBridgeLease(): void {
  holder = null;
  waiters = [];
  liveSplitBuilds = 0;
  stopWatching?.();
  stopWatching = null;
}
