import type { RefObject } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera } from 'three';
import { CameraRig } from './CameraRig';

const scene = vi.hoisted(() => ({
  height: 600,
  perspective: null as unknown,
  orthographic: null as unknown,
}));

// drei's camera components render Three.js cameras inside R3F; in jsdom we
// only need to confirm the rig mounts both and toggles `makeDefault` via the
// `projection` prop. Mocking drei lets us assert on the rendered output and
// the up vector that the rig passes at construction.
vi.mock('@react-three/drei', () => ({
  PerspectiveCamera: ({
    ref,
    makeDefault,
    up,
  }: {
    ref: RefObject<unknown>;
    makeDefault?: boolean;
    up?: [number, number, number];
  }) => (
    <div
      ref={() => void (ref.current = scene.perspective)}
      data-testid="perspective-camera"
      data-make-default={makeDefault ? 'true' : 'false'}
      data-up={up?.join(',') ?? ''}
    />
  ),
  OrthographicCamera: ({
    ref,
    makeDefault,
    up,
  }: {
    ref: RefObject<unknown>;
    makeDefault?: boolean;
    up?: [number, number, number];
  }) => (
    <div
      ref={() => void (ref.current = scene.orthographic)}
      data-testid="orthographic-camera"
      data-make-default={makeDefault ? 'true' : 'false'}
      data-up={up?.join(',') ?? ''}
    />
  ),
}));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: {},
    size: { width: 800, height: scene.height },
    invalidate: vi.fn(),
  }),
}));

describe('CameraRig', () => {
  it('marks the perspective camera as default when projection=perspective', () => {
    const { getByTestId } = render(
      <CameraRig projection="perspective" initialPosition={[100, -100, 80]} />
    );
    expect(getByTestId('perspective-camera').getAttribute('data-make-default')).toBe('true');
    expect(getByTestId('orthographic-camera').getAttribute('data-make-default')).toBe('false');
  });

  it('marks the orthographic camera as default when projection=orthographic', () => {
    const { getByTestId } = render(
      <CameraRig projection="orthographic" initialPosition={[100, -100, 80]} />
    );
    expect(getByTestId('perspective-camera').getAttribute('data-make-default')).toBe('false');
    expect(getByTestId('orthographic-camera').getAttribute('data-make-default')).toBe('true');
  });

  it('passes Z-up to both cameras so OrbitControls binds against the correct up vector', () => {
    const { getByTestId } = render(
      <CameraRig projection="perspective" initialPosition={[100, -100, 80]} />
    );
    expect(getByTestId('perspective-camera').getAttribute('data-up')).toBe('0,0,1');
    expect(getByTestId('orthographic-camera').getAttribute('data-up')).toBe('0,0,1');
  });

  it('keeps the scale of an orthographic view that was zoomed and moved, when it resizes', () => {
    const orthographic = new OrthographicCamera();
    const perspective = new PerspectiveCamera(45);
    perspective.position.set(0, -200, 100);
    Object.assign(scene, { height: 600, perspective, orthographic });
    const rig = (projection: 'perspective' | 'orthographic') => (
      <CameraRig projection={projection} initialPosition={[0, -200, 100]} />
    );
    const { rerender } = render(rig('perspective'));
    rerender(rig('orthographic'));
    const zoom = orthographic.zoom;
    expect(zoom).toBeGreaterThan(1);

    orthographic.position.set(80, -90, 300);
    orthographic.zoom = zoom * 3;
    scene.height = 300;
    rerender(rig('orthographic'));
    expect(orthographic.zoom).toBeCloseTo((zoom * 3) / 2);
  });
});
