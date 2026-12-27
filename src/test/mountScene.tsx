import { act, type ReactNode } from 'react';
import { createRoot, events, extend } from '@react-three/fiber';
import type { ConstructorRepresentation, RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { onTestFinished } from 'vitest';

export interface MountedScene {
  readonly state: () => RootState;
  readonly render: (children: ReactNode) => Promise<void>;
}

const nothing = (): void => {};

/** Takes the place of the WebGL renderer, which jsdom cannot create. */
export const standInRenderer = (canvas: HTMLCanvasElement, render: () => void = nothing) => ({
  domElement: canvas,
  render,
  setSize: nothing,
  setPixelRatio: nothing,
  dispose: nothing,
  shadowMap: {},
  xr: { addEventListener: nothing, removeEventListener: nothing },
});

/**
 * Mounts a real scene that draws on demand, under an orthographic camera. Only
 * the renderer is a stand-in, because jsdom has no WebGL: a test reads what the
 * scene holds and when it asks for a frame, never pixels.
 */
export async function mountScene(children: ReactNode): Promise<MountedScene> {
  const classes = Object.entries<unknown>(THREE).filter(
    (entry): entry is [string, ConstructorRepresentation] => typeof entry[1] === 'function'
  );
  extend(Object.fromEntries(classes));
  const canvas = document.createElement('canvas');
  const root = createRoot(canvas);
  await root.configure({
    gl: () => standInRenderer(canvas),
    orthographic: true,
    events,
    frameloop: 'demand',
    size: { width: 400, height: 300, top: 0, left: 0 },
  });
  const render = (next: ReactNode) => act(async () => root.render(next));
  onTestFinished(() => act(async () => root.unmount()));
  const store = await render(children);
  return {
    state: store.getState,
    render: async (next) => {
      await render(next);
    },
  };
}
