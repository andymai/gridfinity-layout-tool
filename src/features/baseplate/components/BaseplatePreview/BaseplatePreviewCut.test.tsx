import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { BaseplatePreview } from './BaseplatePreview';

vi.mock('@react-three/fiber', () => ({ Canvas: () => null, useThree: vi.fn(), useFrame: vi.fn() }));

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
});

it('opens the Cut view panel in the container that its place is measured from', () => {
  useBaseplatePageStore.getState().setGenerationResult({
    vertices: new Float32Array(9),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    timingMs: 1,
    error: null,
  });
  render(
    <BaseplatePreview
      width={4}
      depth={3}
      gridUnitMm={42}
      gridUnitMmY={42}
      paddingLeft={0}
      paddingRight={0}
      paddingFront={0}
      paddingBack={0}
    />
  );
  fireEvent.keyDown(window, { key: 's' });
  const panel = screen.getByRole('region', { name: 'Cut view' });
  expect(panel.closest('.\\@container')).toHaveClass('absolute', 'inset-0');
  // Older browsers keep `position: fixed` children inside a container, and the
  // toolbar opens a phone's color sheet over the whole page.
  const toolbar = screen.getByRole('button', { name: 'Filament color' });
  expect(toolbar.closest('.\\@container')).toBeNull();
});
