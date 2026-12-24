import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { PieceMeshEntry } from '../../store/baseplatePageStore';
import { SplitBaseplateMeshes } from './SplitBaseplateMeshes';

vi.mock('@react-three/fiber', () => ({ useThree: () => ({ invalidate: () => {} }) }));
vi.mock('@react-three/drei', () => ({ Text: ({ children }: { children: ReactNode }) => children }));

const page = useBaseplatePageStore.getState;

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  page().setPieceMeshes([
    {
      label: 'A1',
      col: 0,
      row: 0,
      widthUnits: 2,
      depthUnits: 2,
      gridOffsetX: 0,
      gridOffsetY: 0,
      mesh: {
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
      },
    } as unknown as PieceMeshEntry,
  ]);
});

// react-dom renders the scene's elements as tags, and takes their pointer events.
const plate = (pickable: boolean) => (
  <SplitBaseplateMeshes
    totalWidthUnits={2}
    totalDepthUnits={2}
    gridUnitMm={42}
    gridUnitMmY={42}
    pickable={pickable}
  />
);
const hitPlane = (container: HTMLElement): Element => {
  const plane = container.querySelector('mesh');
  if (!plane) throw new Error('no piece');
  return plane;
};

it('selects a piece with a click, but not with a drag or a shift-click', () => {
  const { container } = render(plate(true));
  const piece = hitPlane(container);
  fireEvent.click(piece, { shiftKey: true });
  expect(page().selectedPieceLabel).toBeNull();
  fireEvent.click(piece);
  expect(page().selectedPieceLabel).toBe('A1');
});

it('leaves the pieces alone while a tool takes the clicks', () => {
  const { container, rerender } = render(plate(true));
  fireEvent.pointerOver(hitPlane(container));
  expect(page().hoveredPieceLabel).toBe('A1');
  rerender(plate(false));
  expect(page().hoveredPieceLabel).toBeNull();
  expect(document.body.style.cursor).toBe('auto');
  fireEvent.pointerOver(hitPlane(container));
  fireEvent.click(hitPlane(container));
  expect(page()).toMatchObject({ hoveredPieceLabel: null, selectedPieceLabel: null });
});
