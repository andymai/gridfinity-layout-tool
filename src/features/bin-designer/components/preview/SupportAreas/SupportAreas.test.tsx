import { render } from '@testing-library/react';
import { Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import { SupportAreas } from './SupportAreas';

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ invalidate: vi.fn() }),
  useFrame: () => {},
}));

/** At 10 mm above the bed, from x = 0 to 10. */
const PATCH = new Float32Array([0, 0, 10, 10, 0, 10, 10, 10, 10]);
const meshes = (cut: Parameters<typeof SupportAreas>[0]['cut']): number =>
  render(<SupportAreas surface={PATCH} color="#ef4444" cut={cut} />).container.querySelectorAll(
    'mesh'
  ).length;

it('marks a patch on the surface and through what hides it', () => {
  expect(meshes(null)).toBe(2);
});

it('leaves out what a cut takes away, where the scene shows the bin', () => {
  const above = (z: number) => ({ normal: new Vector3(0, 0, 1), constant: -z });
  expect(meshes(above(10 + PREVIEW_Z_OFFSET + 0.01))).toBe(0);
  expect(meshes(above(10 + PREVIEW_Z_OFFSET - 0.01))).toBe(2);
  expect(meshes({ normal: new Vector3(-1, 0, 0), constant: -1 })).toBe(0);
});
