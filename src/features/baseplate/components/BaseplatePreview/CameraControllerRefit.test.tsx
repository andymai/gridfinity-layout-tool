import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import type { Camera } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { CameraController } from './CameraController';

const scene = vi.hoisted(() => ({ camera: null as unknown as Camera }));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: scene.camera,
    invalidate: () => {},
    size: { width: 800, height: 600 },
    get: () => ({ camera: scene.camera }),
  }),
  useFrame: () => {},
}));

const target = new Vector3();
const controlsRef = { current: { target, update: () => {} } as unknown as OrbitControlsType };

function growPlateSeenFrom(camera: Camera): number[] {
  scene.camera = camera;
  const plate = (width: number) => (
    <CameraController
      controlsRef={controlsRef}
      invalidateRef={{ current: null }}
      width={width}
      depth={4}
      gridUnitMm={42}
      gridUnitMmY={42}
      paddingLeft={0}
      paddingRight={0}
      paddingFront={0}
      paddingBack={0}
    />
  );
  const { rerender } = render(plate(4));
  target.set(80, 0, 2.5);
  rerender(plate(8));
  return target.toArray();
}

beforeEach(() => target.set(0, 0, 0));

it('looks at the middle again when it moves back to show a larger plate', () => {
  expect(growPlateSeenFrom(new PerspectiveCamera(45))).toEqual([0, 0, 2.325]);
});

it('keeps the target of a camera that only zooms, which would tilt the view', () => {
  expect(growPlateSeenFrom(new OrthographicCamera())).toEqual([80, 0, 2.5]);
});
