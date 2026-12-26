import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import type { CutoutCanvas3DProps } from '../panel/CutoutsSection/renderer';
import { CutoutWorkspace } from './CutoutWorkspace';

/** The WebGL board: one call for each render, with the props the workspace gave it. */
const board = vi.hoisted(() => vi.fn<(props: CutoutCanvas3DProps) => void>());

vi.mock('../panel/CutoutsSection/renderer', () => ({
  CutoutCanvas3D: (props: CutoutCanvas3DProps) => {
    board(props);
    return <div data-testid="cutout-canvas" />;
  },
}));

const cutout = (id: string, overrides: Partial<Cutout> = {}): Cutout => ({
  id,
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const store = () => useDesignerStore.getState();
const cutouts = () => store().params.cutouts;
const ids = () => cutouts().map((c) => c.id);
const undoSteps = () => store().history.past.length;

/** The props of the latest board render. */
const boardProps = (): CutoutCanvas3DProps => {
  const props = board.mock.lastCall?.[0];
  if (!props) throw new Error('the board has not rendered');
  return props;
};

/** Opens the workspace on a bin that holds `shapes`, each added as the editor adds it. */
const openWith = (shapes: readonly Cutout[]) => {
  store().setCutoutEditorOpen(true);
  for (const shape of shapes) store().addCutout(shape);
  return render(<CutoutWorkspace />);
};

/** Clicks the shapes on the board, the later ones with Shift. */
const select = (...shapeIds: string[]) =>
  act(() => shapeIds.forEach((id, i) => boardProps().onSelectCutout(id, i > 0)));

const press = (key: string, modifiers: KeyboardEventInit = {}) =>
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, ...modifiers })));

const trio = [cutout('a'), cutout('b', { x: 20 }), cutout('c', { x: 40 })];

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  board.mockClear();
});

describe('CutoutWorkspace', () => {
  it('shows the shapes of the bin on the board', () => {
    openWith(trio);

    expect(screen.getByTestId('cutout-canvas')).toBeInTheDocument();
    expect(boardProps().cutouts.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  describe('copies of three shapes', () => {
    it.each([
      ['Ctrl+D', () => press('d', { ctrlKey: true })],
      [
        'Ctrl+C and Ctrl+V',
        () => {
          press('c', { ctrlKey: true });
          press('v', { ctrlKey: true });
        },
      ],
    ])('take one undo step with %s', (_name, copy) => {
      openWith(trio);
      select('a', 'b', 'c');
      const before = undoSteps();

      copy();

      expect(ids()).toHaveLength(6);
      expect(undoSteps()).toBe(before + 1);
      press('z', { ctrlKey: true });
      expect(ids()).toEqual(['a', 'b', 'c']);
    });
  });
});
