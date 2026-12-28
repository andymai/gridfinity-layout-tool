/**
 * Lets one engine worker load at a time on a page that a service worker controls.
 *
 * WebKit bug 322883: a module worker that starts while another one loads sends its
 * static imports past the service worker. On a copy from before a release, only the
 * service worker can still get those files, because it names the copy's deployment.
 * The server answers the direct request with a 404, and the start fails.
 */

/** A load that takes longer than this no longer holds up the next worker. */
const TURN_LIMIT_MS = 5_000;

export interface WorkerTurn {
  /** Calls `start` now, or when the workers ahead have loaded. */
  take(): void;
  /** The worker has loaded or failed, or is not needed any more. */
  end(): void;
}

interface QueuedTurn {
  readonly start: () => void;
  limit?: ReturnType<typeof setTimeout>;
}

const queue: QueuedTurn[] = [];

function begin(turn: QueuedTurn): void {
  turn.limit = setTimeout(() => leave(turn), TURN_LIMIT_MS);
  turn.start();
}

function leave(turn: QueuedTurn): void {
  clearTimeout(turn.limit);
  const index = queue.indexOf(turn);
  if (index === -1) return;
  queue.splice(index, 1);
  // A bridge ends its turn before it stops its worker, and a pool stops its bridges
  // one by one. The next worker must not start in between.
  queueMicrotask(beginFirst);
}

function beginFirst(): void {
  const first = queue.at(0);
  if (first && first.limit === undefined) begin(first);
}

function isControlled(): boolean {
  const container = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  return Boolean(container?.controller);
}

export function workerTurn(start: () => void): WorkerTurn {
  const turn: QueuedTurn = { start };
  return {
    take: () => {
      if (!isControlled()) {
        start();
        return;
      }
      queue.push(turn);
      if (queue.length === 1) begin(turn);
    },
    end: () => leave(turn),
  };
}
