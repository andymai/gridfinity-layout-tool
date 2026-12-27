import { act } from 'react';
import { describe, it, expect, vi } from 'vitest';
import type { Instance } from '@react-three/fiber';
import { Mesh, ShaderMaterial, Vector4, type IUniform } from 'three';
import type { Cutout } from '@/features/bin-designer/types';
import { mountScene } from '@/test/mountScene';
import { CutoutShapeMesh } from './CutoutShapeMesh';

const cutout = (shape: Cutout['shape']): Cutout => ({
  id: 'a',
  shape,
  x: 0,
  y: 0,
  width: 20,
  depth: 20,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
});

const shapeMesh = (shape: Cutout['shape'], isDragging = false) => (
  <CutoutShapeMesh
    cutout={cutout(shape)}
    isSelected={false}
    isGrouped={false}
    isDragging={isDragging}
    binColor="#d4d8dc"
    zoom={1}
    onSelect={vi.fn()}
  />
);

const copy = ({ value }: IUniform<unknown>): unknown =>
  value instanceof Vector4 ? value.toArray() : value;

/**
 * Mounts one shape and records how it looks at each request for a frame. The
 * board draws on demand, so a look that is set after the last request stays
 * off the screen.
 */
async function mountShape(shape: Cutout['shape'], uniform: string) {
  const scene = await mountScene(shapeMesh(shape));
  const [mesh] = scene
    .state()
    .scene.children.flatMap((child) => [child, ...child.children])
    .filter((child): child is Mesh => child instanceof Mesh);
  // Read once: the unmount takes the shader off the mesh and can then ask for a frame.
  const { material } = mesh;
  if (!(material instanceof ShaderMaterial)) throw new Error('no shader on the shape');
  const look = () => copy(material.uniforms[uniform]);
  const asked: unknown[] = [];
  act(() => scene.state().set({ invalidate: () => asked.push(look()) }));
  return { scene, mesh: mesh as Instance['object'], look, asked };
}

describe('CutoutShapeMesh', () => {
  it.each<[Cutout['shape'], string]>([
    ['rectangle', 'u_fillColor'],
    ['circle', 'u_fillColor'],
    ['polygon', 'u_opacity'],
  ])('asks for a frame once a dragged %s looks dragged', async (shape, uniform) => {
    const { scene, look, asked } = await mountShape(shape, uniform);
    const still = look();

    await scene.render(shapeMesh(shape, true));

    expect(look()).not.toEqual(still);
    expect(asked.at(-1)).toEqual(look());
  });

  it('asks for a frame once the outline of a hovered shape is dark, and again when it is not', async () => {
    const { mesh, look, asked } = await mountShape('rectangle', 'u_strokeColor');
    const plain = look();
    const hover = async (event: 'onPointerEnter' | 'onPointerLeave') =>
      act(async () => mesh.__r3f?.handlers[event]?.({}));

    await hover('onPointerEnter');
    expect(look()).not.toEqual(plain);
    expect(asked.at(-1)).toEqual(look());

    await hover('onPointerLeave');
    expect(look()).toEqual(plain);
    expect(asked.at(-1)).toEqual(plain);
  });
});
