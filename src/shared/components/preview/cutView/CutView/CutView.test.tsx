import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import {
  BoxGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from 'three';
import { DEFAULT_CUT, cutPlane } from '../cutPlacement';
import type { ResolvedCut } from '../useCut';
import { CutView } from './CutView';

interface FakeState {
  gl: { localClippingEnabled: boolean; domElement: HTMLCanvasElement };
  camera: PerspectiveCamera;
  size: { width: number; height: number };
  controls: { enabled: boolean };
  raycaster: Raycaster;
  invalidate: () => void;
  get: () => FakeState;
  set: (next: (state: FakeState) => Partial<FakeState>) => void;
}

const fake = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  frames: [] as { run: (state: unknown) => void; priority: number }[],
}));
vi.mock('@react-three/fiber', async () => {
  const { useLayoutEffect } = await import('react');
  return {
    useThree: () => fake.state,
    useFrame: (run: (state: unknown) => void, priority = 0) => {
      useLayoutEffect(() => {
        fake.frames.push({ run, priority });
      }, [run, priority]);
    },
  };
});

const BODY = { min: [-63, -42, 0], max: [63, 42, 35] } as const;
const at = (offsetMm: number): ResolvedCut => ({
  placement: { ...DEFAULT_CUT, axis: 'x' },
  offsetMm,
  centerMm: 63,
  range: { min: 0.2, max: 125.8 },
  plane: cutPlane({ ...DEFAULT_CUT, axis: 'x' }, BODY, offsetMm),
});

function setUp(): FakeState {
  const camera = new PerspectiveCamera(45, 1, 0.1, 2000);
  camera.position.set(0, -200, 0);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const state: FakeState = {
    gl: { localClippingEnabled: false, domElement: document.createElement('canvas') },
    camera,
    size: { width: 400, height: 400 },
    controls: { enabled: true },
    raycaster: new Raycaster(new Vector3(200, 0, 10), new Vector3(-1, 0, 0)),
    invalidate: vi.fn(),
    get: () => state,
    set: (next) => void Object.assign(state, next(state)),
  };
  fake.state = state as unknown as Record<string, unknown>;
  return state;
}

const props = {
  modelRef: { current: null as Group | null },
  highlight: '#3b82f6',
  onModelBox: vi.fn(),
};
/** Where a click from the right meets the two walls of one mesh, nearest first. */
function wallsHit({ raycaster }: FakeState): number[] {
  const walls = new Mesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial({ side: DoubleSide }));
  return raycaster.intersectObject(walls, true).map(({ point }) => Math.round(point.x));
}

describe('CutView', () => {
  let state: FakeState;
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    state = setUp();
  });

  it('leaves the renderer and the clicks alone until there is a cut, and again after it', () => {
    const { rerender } = render(
      <CutView cut={null} {...props}>
        bin
      </CutView>
    );
    expect(state.gl.localClippingEnabled).toBe(false);
    expect(wallsHit(state)).toEqual([10, -10]);

    rerender(
      <CutView cut={at(63)} {...props}>
        bin
      </CutView>
    );
    expect(state.gl.localClippingEnabled).toBe(true);
    expect(wallsHit(state)).toEqual([-10]);

    rerender(
      <CutView cut={null} {...props}>
        bin
      </CutView>
    );
    expect(state.gl.localClippingEnabled).toBe(false);
    expect(wallsHit(state)).toEqual([10, -10]);
  });

  it('moves the cut before the handle that follows it in the same frame', () => {
    fake.frames.length = 0;
    const modelRef = { current: null as Group | null };
    const onModelBox = vi.fn();
    render(
      <CutView {...props} cut={at(63)} modelRef={modelRef} onModelBox={onModelBox} onMove={vi.fn()}>
        bin
      </CutView>
    );
    modelRef.current = new Group().add(new Mesh(new BoxGeometry(126, 84, 35)));
    expect(fake.frames.length).toBeGreaterThan(1);
    const [first] = [...fake.frames].sort((a, b) => a.priority - b.priority);
    expect(first.priority).toBeLessThan(0);
    act(() => first.run(state));
    expect(onModelBox).toHaveBeenCalledOnce();
  });

  it('filters clicks by where the cut is now', () => {
    const { rerender } = render(
      <CutView cut={at(63)} {...props}>
        bin
      </CutView>
    );
    rerender(
      <CutView cut={at(80)} {...props}>
        bin
      </CutView>
    );
    expect(wallsHit(state)).toEqual([10, -10]);
  });

  it('has a handle only where it can be dragged', () => {
    const { container, rerender } = render(
      <CutView cut={at(63)} {...props}>
        bin
      </CutView>
    );
    expect(container.querySelector('sphereGeometry, spheregeometry')).toBeNull();
    rerender(
      <CutView cut={at(63)} {...props} onMove={vi.fn()}>
        bin
      </CutView>
    );
    expect(container.querySelector('sphereGeometry, spheregeometry')).not.toBeNull();
  });

  it('moves the cut with the pointer, within the model, while orbiting waits', () => {
    const onMove = vi.fn();
    const { container } = render(
      <CutView cut={at(63)} {...props} onMove={onMove}>
        bin
      </CutView>
    );
    const grip = container.querySelector('spheregeometry, sphereGeometry')?.parentElement;
    if (!grip) throw new Error('no handle');
    fireEvent.pointerDown(grip, { button: 0, clientX: 200, clientY: 200 });
    expect(state.controls.enabled).toBe(false);

    const drag = (clientX: number) =>
      act(
        () => void window.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY: 200 }))
      );
    drag(300);
    const [moved] = onMove.mock.calls.at(-1) as [number];
    expect(moved).toBeGreaterThan(63);
    expect(moved).toBeLessThan(125.8);
    drag(9000);
    expect(onMove).toHaveBeenLastCalledWith(125.8);

    act(() => void window.dispatchEvent(new MouseEvent('pointerup')));
    expect(state.controls.enabled).toBe(true);
    onMove.mockClear();
    drag(100);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('leaves a press alone where the handle is hidden', () => {
    const { container } = render(
      <CutView cut={at(63)} {...props} onMove={vi.fn()}>
        bin
      </CutView>
    );
    const grip = container.querySelector('spheregeometry, sphereGeometry')?.parentElement;
    if (!grip?.parentElement) throw new Error('no handle');
    Object.assign(grip.parentElement, { visible: false });
    fireEvent.pointerDown(grip, { button: 0, clientX: 200, clientY: 200 });
    expect(state.controls.enabled).toBe(true);
  });

  it('gives orbiting back when the cut ends in the middle of a drag', () => {
    const { container, rerender } = render(
      <CutView cut={at(63)} {...props} onMove={vi.fn()}>
        bin
      </CutView>
    );
    const grip = container.querySelector('spheregeometry, sphereGeometry')?.parentElement;
    if (!grip) throw new Error('no handle');
    fireEvent.pointerDown(grip, { button: 0, clientX: 200, clientY: 200 });
    rerender(
      <CutView cut={null} {...props}>
        bin
      </CutView>
    );
    expect(state.controls.enabled).toBe(true);
  });
});
