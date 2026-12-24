import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLabsStore } from '@/core/store/labs';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { BaseplatePreview } from './BaseplatePreview';

const canvas = vi.hoisted(() => ({ fails: false }));
vi.mock('@react-three/fiber', () => ({
  Canvas: () => {
    if (canvas.fails) throw new Error('the scene broke');
    return null;
  },
  useThree: vi.fn(),
  useFrame: vi.fn(),
}));

beforeEach(() => {
  canvas.fails = false;
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
});

function showPlate(): void {
  useBaseplatePageStore.getState().setGenerationResult({
    vertices: new Float32Array(9),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    timingMs: 1,
    error: null,
  });
  renderPreview();
}

function renderPreview(): void {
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
}

it('opens the Cut view panel in the container that its place is measured from', () => {
  showPlate();
  fireEvent.keyDown(window, { key: 's' });
  const panel = screen.getByRole('region', { name: 'Cut view' });
  expect(panel.closest('.\\@container')).toHaveClass('absolute', 'inset-0');
  // Older browsers keep `position: fixed` children inside a container, and the
  // toolbar opens a phone's color sheet over the whole page.
  const toolbar = screen.getByRole('button', { name: 'Filament color' });
  expect(toolbar.closest('.\\@container')).toBeNull();
});

it('has the two bars in place of the old toolbar, with the labs feature on', () => {
  useLabsStore.getState().enableFeature('model_editing');
  showPlate();
  expect(screen.getByRole('toolbar', { name: 'View controls' })).toBeInTheDocument();
  expect(screen.getByRole('toolbar', { name: '3D tools' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Filament color' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
  expect(screen.getByRole('region', { name: 'Cut view' })).toBeInTheDocument();
});

it('shows the cut panel or the tools on a phone, and never both', () => {
  const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
  useLabsStore.getState().enableFeature('model_editing');
  showPlate();
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const panel = () => screen.queryByRole('region', { name: 'Cut view' });
  press('Measure');
  press('Cut view');
  expect(panel()).toBeInTheDocument();
  expect(screen.queryByRole('toolbar', { name: '3D tools' })).toBeNull();
  press('Done');
  expect(panel()).toBeNull();
  press('Measure');
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  width.mockRestore();
});

it('keeps the bars, and the list open in them, while a stack is built from the plate', () => {
  useLabsStore.getState().enableFeature('model_editing');
  showPlate();
  fireEvent.click(screen.getByRole('button', { name: 'Plate features' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Vertical stack' }));
  expect(screen.getByRole('toolbar', { name: 'View controls' })).toBeInTheDocument();
  const row = screen.getByRole('button', { name: 'Vertical stack' });
  expect(row).toHaveFocus();
  expect(row.closest('.opacity-0')).toBeNull();
  expect(screen.getByRole('button', { name: 'Views' }).closest('.opacity-0')).toBeNull();
});

it('keeps the bars away until there is a plate to look at', () => {
  useLabsStore.getState().enableFeature('model_editing');
  renderPreview();
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
  expect(screen.queryByRole('toolbar')).toBeNull();
});

it('keeps the bars off the message of a broken 3D view', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  canvas.fails = true;
  useLabsStore.getState().enableFeature('model_editing');
  showPlate();
  expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  expect(screen.queryByRole('toolbar')).toBeNull();
  quiet.mockRestore();
});

it.each([
  ['a short screen', 'innerHeight'],
  ['a phone', 'innerWidth'],
] as const)('says that a plate is being built beside the cut panel on %s', (_, side) => {
  const size = vi.spyOn(window, side, 'get').mockReturnValue(390);
  useLabsStore.getState().enableFeature('model_editing');
  showPlate();
  act(() => useBaseplatePageStore.getState().setGenerationStatus('generating'));
  fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
  expect(screen.queryByRole('toolbar', { name: '3D tools' })).toBeNull();
  expect(screen.getByRole('status')).toBeInTheDocument();
  size.mockRestore();
});
