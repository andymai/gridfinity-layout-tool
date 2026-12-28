import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DRACOLoader, GLTFLoader } from 'three-stdlib';

const loaderState = vi.hoisted(() => ({
  calls: [] as Array<{ loader: unknown; url: unknown; extend: unknown }>,
  cleared: [] as Array<{ loader: unknown; url: unknown }>,
}));

vi.mock('@react-three/fiber', () => ({
  useLoader: Object.assign(
    (loader: unknown, url: unknown, extend: unknown) => {
      loaderState.calls.push({ loader, url, extend });
      return { scene: null };
    },
    {
      clear: (loader: unknown, url: unknown) => {
        loaderState.cleared.push({ loader, url });
      },
    }
  ),
}));

import { clearGlb, useGlb } from '@/shared/webgl/useGlb';

function extendFromCall(index: number): (loader: GLTFLoader) => void {
  const call = loaderState.calls[index];
  if (!call || typeof call.extend !== 'function') throw new Error('no extension passed');
  return call.extend as (loader: GLTFLoader) => void;
}

describe('useGlb', () => {
  beforeEach(() => {
    loaderState.calls = [];
    loaderState.cleared = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads the url with the GLTFLoader of three-stdlib', () => {
    useGlb('/models/a.glb');
    expect(loaderState.calls[0]?.loader).toBe(GLTFLoader);
    expect(loaderState.calls[0]?.url).toBe('/models/a.glb');
  });

  it('gives the loader a Draco decoder on the self-hosted /draco/ path', () => {
    const setDecoderPath = vi.spyOn(DRACOLoader.prototype, 'setDecoderPath');
    useGlb('/models/a.glb');
    const loader = new GLTFLoader();
    extendFromCall(0)(loader);

    expect(loader.dracoLoader).toBeInstanceOf(DRACOLoader);
    expect(setDecoderPath).toHaveBeenCalledWith('/draco/');
    expect(setDecoderPath).not.toHaveBeenCalledWith(expect.stringContaining('gstatic'));
  });

  it('shares one Draco decoder between two loads', () => {
    useGlb('/models/a.glb');
    useGlb('/models/b.glb');
    const first = new GLTFLoader();
    const second = new GLTFLoader();
    extendFromCall(0)(first);
    extendFromCall(1)(second);

    expect(first.dracoLoader).toBeInstanceOf(DRACOLoader);
    expect(second.dracoLoader).toBe(first.dracoLoader);
  });

  it('sets no meshopt decoder', () => {
    useGlb('/models/a.glb');
    const loader = new GLTFLoader();
    const setMeshoptDecoder = vi.spyOn(loader, 'setMeshoptDecoder');
    extendFromCall(0)(loader);
    expect(setMeshoptDecoder).not.toHaveBeenCalled();
  });

  it('clears the cached load of a url', () => {
    clearGlb('/models/a.glb');
    expect(loaderState.cleared).toEqual([{ loader: GLTFLoader, url: '/models/a.glb' }]);
  });
});
