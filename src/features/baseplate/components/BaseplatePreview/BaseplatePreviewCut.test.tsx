import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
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
  // bar opens a phone's sheets over the whole page.
  const bar = screen.getByRole('toolbar', { name: 'View controls' });
  expect(bar.closest('.\\@container')).toBeNull();
});

it('shows the cut panel or the tools on a phone, and never both', () => {
  const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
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
  renderPreview();
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
  expect(screen.queryByRole('toolbar')).toBeNull();
});

it('keeps the bars off the message of a broken 3D view', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  canvas.fails = true;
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
  showPlate();
  act(() => useBaseplatePageStore.getState().setGenerationStatus('generating'));
  fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
  expect(screen.queryByRole('toolbar', { name: '3D tools' })).toBeNull();
  expect(screen.getByRole('status')).toBeInTheDocument();
  size.mockRestore();
});

it('takes the answer to a previewed change in the place of the tools, also beside the cut panel on a phone', () => {
  const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
  usePreviewAnswer.setState({
    answer: { applyLabel: 'Apply', apply: vi.fn(), discard: vi.fn(), focusChat: null },
  });
  showPlate();
  expect(screen.queryByRole('button', { name: "Don't apply" })).toBeNull();
  act(() => useBaseplatePageStore.getState().setPreviewParams(DEFAULT_BASEPLATE_PARAMS));
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  expect(screen.queryByRole('toolbar', { name: '3D tools' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  act(() => usePreviewAnswer.setState({ answer: null }));
  fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
  expect(screen.getByRole('toolbar', { name: '3D tools' })).toBeInTheDocument();
  width.mockRestore();
});
