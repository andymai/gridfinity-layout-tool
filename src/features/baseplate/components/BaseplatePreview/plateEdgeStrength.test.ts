import { OrthographicCamera, PerspectiveCamera } from 'three';
import type { Camera } from 'three';
import { describe, expect, it } from 'vitest';
import { plateEdgeStrength, pxPerMm } from './plateEdgeStrength';

type Point = [number, number, number];

function aim<T extends Camera>(camera: T, from: Point, to: Point): T {
  camera.position.set(...from);
  camera.up.set(0, 1, 0);
  camera.lookAt(...to);
  camera.updateMatrixWorld();
  return camera;
}

const perspective = () => new PerspectiveCamera(90, 1, 0.1, 1000);

describe('pxPerMm', () => {
  it('is the size on screen of a millimeter where the camera looks', () => {
    expect(pxPerMm(aim(perspective(), [0, 0, 100], [0, 0, 0]), 400)).toBeCloseTo(2);
    expect(pxPerMm(aim(perspective(), [0, 0, 200], [0, 0, 0]), 400)).toBeCloseTo(1);
  });

  it('follows a close look at a corner, far from the center', () => {
    expect(pxPerMm(aim(perspective(), [900, 0, 100], [900, 0, 0]), 400)).toBeCloseTo(2);
  });

  it('takes the distance to the center when the camera looks past the plates', () => {
    expect(pxPerMm(aim(perspective(), [0, -200, 0], [0, 0, 0]), 400)).toBeCloseTo(1);
    expect(pxPerMm(aim(perspective(), [0, 0, 200], [0, 0, 300]), 400)).toBeCloseTo(1);
  });

  it('is the same at every distance for an orthographic camera', () => {
    const camera = new OrthographicCamera(-50, 50, 50, -50, 0.1, 1000);
    expect(pxPerMm(aim(camera, [0, 0, 100], [0, 0, 0]), 400)).toBeCloseTo(4);
    expect(pxPerMm(aim(camera, [0, 0, 500], [0, 0, 0]), 400)).toBeCloseTo(4);
  });
});

describe('plateEdgeStrength', () => {
  it('is faint at the size of a plate on a phone, and full on a sharp desktop screen', () => {
    expect(plateEdgeStrength(1.13)).toBeLessThan(0.2);
    expect(plateEdgeStrength(3.2)).toBe(1);
  });

  it('never drops to nothing, and grows steadily', () => {
    const steps = [0.1, 1.13, 1.6, 2, 2.5, 3.2].map(plateEdgeStrength);
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });
});
