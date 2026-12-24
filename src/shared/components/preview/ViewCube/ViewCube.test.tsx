import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Vector3 } from 'three';
import { ViewCube } from './ViewCube';

interface CubeProps {
  readonly faces: string[];
  readonly onClick: (e: object) => null;
}
const cube = vi.hoisted(() => ({ props: null as CubeProps | null }));
vi.mock('@react-three/drei', () => ({
  GizmoHelper: ({ children }: { children: ReactNode }) => children,
  GizmoViewcube: (props: CubeProps) => {
    cube.props = props;
    return <output />;
  },
}));

const onView = vi.fn();
const onPressBehind = vi.fn();
const stopPropagation = vi.fn();
const click = (at: { face?: number[]; part?: number[]; delta?: number }): void => {
  cube.props?.onClick({
    stopPropagation,
    delta: at.delta ?? 0,
    nativeEvent: {},
    face: { normal: new Vector3(...(at.face ?? [0, 0, 1])) },
    eventObject: { position: new Vector3(...(at.part ?? [])), up: new Vector3(0, 1, 0) },
  });
};

beforeEach(() => {
  onView.mockClear();
  render(
    <div onPointerDown={onPressBehind}>
      <ViewCube onView={onView} />
    </div>
  );
});

it('names its faces for a scene whose up is z', () => {
  expect(cube.props?.faces).toEqual(['Right', 'Left', 'Back', 'Front', 'Top', 'Bottom']);
});

it.each([
  ['a side', { face: [1, 0, 0] }, [1, 0, 0]],
  ['the top', { face: [0, 0, 1] }, 'top'],
  ['the bottom, with a side to face', { face: [0, 0, -1] }, [0, -0.01, -1]],
  ['a corner, whatever face of it is hit', { part: [0.4, -0.4, 0.4] }, [0.4, -0.4, 0.4]],
])('turns to %s', (_name, at, view) => {
  click(at);
  expect(onView).toHaveBeenCalledExactlyOnceWith(view);
  expect(stopPropagation).toHaveBeenCalled();
});

it('takes a drag that ends on it for no click', () => {
  click({ face: [1, 0, 0], delta: 30 });
  expect(onView).not.toHaveBeenCalled();
});

it('keeps a press from what is behind it', () => {
  fireEvent.pointerDown(screen.getByRole('status'));
  expect(onPressBehind).not.toHaveBeenCalled();
});
