import { useLoader } from '@react-three/fiber';
import type { ObjectMap } from '@react-three/fiber';
import { DRACOLoader, GLTFLoader } from 'three-stdlib';
import type { GLTF } from 'three-stdlib';

// Self-hosted because the site CSP blocks the default gstatic CDN (#5279).
// No meshopt decoder is set: no model of the app uses meshopt compression.
const DRACO_DECODER_PATH = '/draco/';

let dracoLoader: DRACOLoader | null = null;

function withDraco(loader: GLTFLoader): void {
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  }
  loader.setDRACOLoader(dracoLoader);
}

/**
 * Loads a GLB (plain or Draco-compressed) and suspends until it resolves.
 * Call it under a `<Suspense>` inside an R3F `<Canvas>`.
 *
 * @param url Model URL; it is also the cache key.
 * @returns The parsed glTF. Its scene and geometries are shared by every
 *   caller of the same URL, so clone before mutating and never dispose them.
 * @throws The load error, to the nearest error boundary. The failure stays
 *   cached for that URL, so every later call throws it again until
 *   `clearGlb(url)` runs.
 */
export function useGlb(url: string): GLTF & ObjectMap {
  return useLoader(GLTFLoader, url, withDraco);
}

/**
 * Drops the cached result for `url`, loaded or failed, so the next `useGlb`
 * call fetches again. Call it from an error boundary to allow a retry.
 *
 * @param url The model URL that was passed to `useGlb`.
 * @returns Nothing. A URL with no cached entry is a no-op.
 */
export function clearGlb(url: string): void {
  useLoader.clear(GLTFLoader, url);
}
