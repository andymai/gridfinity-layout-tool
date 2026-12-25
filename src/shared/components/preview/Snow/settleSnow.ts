import type { SnowField } from './snowField';

const TIMEOUT_MS = 20_000;

/**
 * Works out where snow settles, away from the page's own thread. Without an
 * answer the snow only falls. Returns a function that stops the work.
 */
export function settleSnow(
  positions: Float32Array<ArrayBuffer>,
  onField: (field: SnowField) => void
): () => void {
  if (typeof Worker === 'undefined') return () => undefined;
  const worker = new Worker(new URL('./snowField.worker.ts', import.meta.url), { type: 'module' });
  const stop = (): void => {
    clearTimeout(timer);
    worker.terminate();
  };
  const timer = setTimeout(stop, TIMEOUT_MS);
  worker.onmessage = ({ data }: MessageEvent<SnowField | null>) => {
    stop();
    if (data) onField(data);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    stop();
  };
  worker.postMessage(positions, [positions.buffer]);
  return stop;
}
