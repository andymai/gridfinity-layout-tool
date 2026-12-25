import { act, render } from '@testing-library/react';
import {
  BoxGeometry,
  EventDispatcher,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Snow } from './Snow';
import { shakeSnow } from './shakeSnow';
import type { SnowField } from './snowField';
import { SnowScene } from './snowScene';

type Frame = (state: unknown, delta: number) => void;
const fiber = vi.hoisted(() => ({
  frame: null as Frame | null,
  invalidate: vi.fn(),
  canvas: Object.assign(document.createElement('canvas'), { height: 800 }),
  camera: null as unknown,
  controls: null as unknown,
}));
vi.mock('@react-three/fiber', () => ({
  useThree: (pick?: (state: unknown) => unknown) => {
    const { invalidate, canvas, camera, controls } = fiber;
    const state = { invalidate, gl: { domElement: canvas }, camera, controls };
    return pick ? pick(state) : state;
  },
  useFrame: (frame: Frame) => {
    fiber.frame = frame;
  },
}));
const settled = vi.hoisted(() => ({ on: vi.fn(), stop: vi.fn() }));
vi.mock('./settleSnow', () => ({
  settleSnow: (...args: unknown[]) => {
    settled.on(...args);
    return settled.stop;
  },
}));

const FIELD: SnowField = {
  layers: [],
  half: [5, 5],
  center: [0, 0],
  floorZ: 0,
};

function modelOf(): { readonly current: Group } {
  const model = new Group();
  const box = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
  box.position.z = 5;
  model.add(box);
  model.updateMatrixWorld(true);
  return { current: model };
}

/** Draws each frame that the snow asks for, `lateMs` after it asks. */
function pass(seconds: number, lateMs = 0): number {
  let drawn = 0;
  for (const end = performance.now() + seconds * 1000; performance.now() < end;) {
    fiber.invalidate.mockClear();
    act(() => void vi.advanceTimersByTime(33));
    if (fiber.invalidate.mock.calls.length === 0) continue;
    act(() => void vi.advanceTimersByTime(lateMs));
    fiber.frame?.(null, 0.033);
    drawn += 1;
  }
  return drawn;
}

function start(settles = true) {
  const modelRef = modelOf();
  const view = render(
    <Snow modelRef={modelRef} isMobile={false} settles={settles} throws viewCube={false} />
  );
  fiber.frame?.(null, 0.033);
  return { ...view, modelRef };
}

describe('Snow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('works out where snow settles once the model stands still', () => {
    const { modelRef } = start();
    pass(0.6);
    modelRef.current.position.x = 3;
    modelRef.current.updateMatrixWorld(true);
    pass(1);
    expect(settled.on).not.toHaveBeenCalled();
    pass(1);
    expect(settled.on).toHaveBeenCalledOnce();
    const [positions] = settled.on.mock.calls[0] as [Float32Array];
    expect(positions).toHaveLength(12 * 9);
    expect(Math.max(...positions)).toBeCloseTo(10);
    pass(3);
    expect(settled.on).toHaveBeenCalledOnce();
  });

  it('starts again for another model', () => {
    const { modelRef } = start();
    pass(2);
    modelRef.current.position.x = 3;
    modelRef.current.updateMatrixWorld(true);
    pass(2);
    expect(settled.stop).toHaveBeenCalled();
    expect(settled.on).toHaveBeenCalledTimes(2);
  });

  it('hides the snow on the model while the bare model is needed, and keeps falling', () => {
    const showSettled = vi.spyOn(SnowScene.prototype, 'showSettled');
    const { rerender, modelRef } = start(false);
    expect(pass(3)).toBeGreaterThan(50);
    expect(showSettled).toHaveBeenLastCalledWith(false);
    rerender(<Snow modelRef={modelRef} isMobile={false} settles throws viewCube={false} />);
    pass(1);
    expect(showSettled).toHaveBeenLastCalledWith(true);
    expect(settled.on).toHaveBeenCalledOnce();
  });

  it('comes to rest when nobody is there, and falls again for the next move', () => {
    start();
    pass(125);
    expect(pass(5)).toBe(0);
    window.dispatchEvent(new Event('pointermove'));
    expect(fiber.invalidate).toHaveBeenCalled();
    fiber.frame?.(null, 0.033);
    expect(pass(3)).toBeGreaterThan(50);
  });

  it('stops falling on a device that cannot keep up', () => {
    start();
    pass(8, 80);
    expect(pass(5, 80)).toBe(0);
  });

  it('rests no longer while the snow on the model still settles', () => {
    const advance = vi.spyOn(SnowScene.prototype, 'advance').mockReturnValue(true);
    start();
    pass(8, 80);
    expect(advance.mock.lastCall?.[1]).toBe(false);
    pass(59, 80);
    expect(advance.mock.lastCall?.[1]).toBe(true);
  });

  it('falls again by itself after a rest, in case the device was only busy', () => {
    start();
    pass(8, 80);
    expect(pass(5)).toBe(0);
    fiber.invalidate.mockClear();
    vi.advanceTimersByTime(60_000);
    expect(fiber.invalidate).toHaveBeenCalledOnce();
    fiber.frame?.(null, 0.033);
    expect(pass(3)).toBeGreaterThan(50);
  });

  describe('a turn of the view', () => {
    const controls = Object.assign(new EventDispatcher<{ start: object; end: object }>(), {
      target: new Vector3(),
    });
    const camera = new PerspectiveCamera();
    beforeEach(() => {
      camera.position.set(100, 0, 50);
      Object.assign(fiber, { camera, controls });
    });
    afterEach(() => {
      Object.assign(fiber, { camera: null, controls: null });
    });
    const turn = (radPerFrame: number, frames = 8, seconds = 0.033): void => {
      const up = new Vector3(0, 0, 1);
      for (let i = 0; i < frames; i++) {
        camera.position.applyAxisAngle(up, radPerFrame);
        fiber.frame?.(null, seconds);
      }
    };

    it('is not taken for a shake because the frames are slow', () => {
      const shake = vi.spyOn(SnowScene.prototype, 'shake');
      start();
      controls.dispatchEvent({ type: 'start' });
      turn(0.5, 8, 0.25);
      expect(shake).not.toHaveBeenCalled();
    });

    it.each([
      ['a fast drag', true, 0.25, 1],
      ['a slow drag', true, 0.05, 0],
      ['a fast turn that nobody holds, such as a preset,', false, 0.25, 0],
    ])('%s shakes the snow: held %s, %s rad a frame', (_, held, radPerFrame, times) => {
      const shake = vi.spyOn(SnowScene.prototype, 'shake');
      start();
      if (held) controls.dispatchEvent({ type: 'start' });
      turn(radPerFrame);
      expect(shake).toHaveBeenCalledTimes(times);
      controls.dispatchEvent({ type: 'end' });
      turn(0.25);
      expect(shake).toHaveBeenCalledTimes(times);
    });
  });

  it('is shaken once when something asks for it, but not on a device that cannot keep up', () => {
    const shake = vi.spyOn(SnowScene.prototype, 'shake');
    const { unmount } = start();
    pass(1);
    fiber.invalidate.mockClear();
    shakeSnow();
    expect(fiber.invalidate).toHaveBeenCalledOnce();
    pass(1);
    expect(shake).toHaveBeenCalledOnce();
    pass(8, 80);
    shakeSnow();
    fiber.frame?.(null, 0.033);
    pass(70);
    expect(shake).toHaveBeenCalledOnce();
    unmount();
    fiber.invalidate.mockClear();
    shakeSnow();
    expect(fiber.invalidate).not.toHaveBeenCalled();
  });

  it('stops falling when the page is too busy to run its timers', () => {
    start();
    let behind = 0;
    const clock = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => clock() + behind);
    for (let i = 0; i < 60; i++) {
      behind += 80;
      act(() => void vi.advanceTimersByTime(33));
      fiber.frame?.(null, 0.1);
    }
    pass(3);
    expect(pass(3)).toBe(0);
  });

  it('stops all work when it goes', () => {
    const { unmount } = start();
    pass(2);
    const [, onField] = settled.on.mock.calls[0] as [Float32Array, (field: SnowField) => void];
    onField(FIELD);
    unmount();
    expect(settled.stop).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
