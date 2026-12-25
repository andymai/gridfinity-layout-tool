import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, OrthographicCamera } from 'three';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { loosePart } from '../loosePart';
import { LooseHighlight } from './LooseHighlight';

const scene = { invalidate: vi.fn() };
const drawn = vi.hoisted(() => new Set<{ run: (state: unknown) => void }>());
vi.mock('@react-three/fiber', async () => {
  const { useEffect, useRef } = await import('react');
  return {
    useThree: () => scene,
    useFrame: (run: (state: unknown) => void) => {
      const own = useRef({ run });
      useEffect(() => {
        own.current.run = run;
      });
      useEffect(() => {
        const { current } = own;
        drawn.add(current);
        return () => void drawn.delete(current);
      }, []);
    },
  };
});

const D = DEFAULT_BIN_PARAMS;
const parts = binParts({ ...D, lid: { ...D.lid, enabled: true } }).filter(
  ({ kind }) => kind === 'lid'
);

/** Seen from the front, at four px for each mm. */
const camera = new OrthographicCamera(-100, 100, 50, -50, 1, 500);
camera.up.set(0, 0, 1);
camera.position.set(0, -200, 0);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
/** The part finds its mesh in one frame, and says where it is in the next. */
const frames = (): void => {
  for (let i = 0; i < 2; i++) {
    act(() => drawn.forEach(({ run }) => run({ camera, size: { width: 800, height: 400 } })));
  }
};

const lid = new Mesh(new BoxGeometry(20, 10, 4));
lid.userData = loosePart('lid');
const feet = new Mesh(new BoxGeometry(80, 10, 4));
feet.userData = loosePart('feet');
const model = new Group().add(lid, feet);
const onPlace = vi.fn();
const show = (selected = true, cut: CutPlaneEquation | null = null) =>
  render(
    <LooseHighlight
      {...{ modelRef: { current: model }, parts, color: '#3b82f6', selected, cut, onPlace }}
    />
  );
const place = () => {
  frames();
  return onPlace.mock.lastCall?.[0];
};

beforeEach(() => {
  onPlace.mockClear();
  lid.position.set(0, 0, 0);
  lid.visible = true;
});

it('covers the mesh of the part, and no other', () => {
  show();
  const { left, right, top, bottom } = place();
  expect([left, right, top, bottom].map(Math.round)).toEqual([360, 440, 192, 208]);
});

it('goes along as the part slides', () => {
  show();
  const before = place();
  lid.position.z = 30;
  expect(place().top).toBeCloseTo(before.top - 120);
});

it('ends at a cut', () => {
  show(true, { normal: { x: -1, y: 0, z: 0 }, constant: 0 });
  const { left, right } = place();
  expect([left, right].map(Math.round)).toEqual([360, 400]);
});

it('is outlined once it is selected, and gone with its mesh', () => {
  const { container, unmount } = show(false);
  frames();
  expect(container.querySelector('mesh')).not.toBeNull();
  expect(container.querySelector('linesegments')).toBeNull();
  unmount();
  const own = show().container;
  frames();
  expect(own.querySelector('linesegments')).not.toBeNull();
  lid.visible = false;
  frames();
  expect(own.querySelector('mesh')).toBeNull();
});
