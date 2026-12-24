import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { poseAbout } from './previewCanvasCamera';

const LOW = [0, 0, 21] as const;
const HIGH = [0, 0, 38.5] as const;
const PANNED = { position: [90, -90, 80], target: [5, 0, 24], up: [0, 0, 1] } as const;

it('keeps the pan of a pose between two bins with the same middle', () => {
  expect(poseAbout(LOW, LOW, PANNED)).toBe(PANNED);
});

it('looks from the same place at the middle of a bin of another height', () => {
  expect(poseAbout(LOW, HIGH, PANNED)).toEqual({ ...PANNED, target: LOW });
});

it('keeps an orthographic zoom, and turns by where the camera stands', () => {
  const orthographicEye = [200, -200, 171] as const;
  const zoomedIn = new Vector3(...orthographicEye).sub(new Vector3(...HIGH)).setLength(90);
  const [x, y, z] = zoomedIn.add(new Vector3(...HIGH)).toArray();
  const pose = poseAbout(LOW, HIGH, {
    position: [x, y, z],
    target: HIGH,
    up: [0, 0, 1],
    orthographicEye,
  });
  const sight = new Vector3(...pose.position).sub(new Vector3(...LOW));
  expect(pose.target).toEqual(LOW);
  expect(sight.length()).toBeCloseTo(90);
  expect(sight.angleTo(new Vector3(200, -200, 150))).toBeCloseTo(0);
});
