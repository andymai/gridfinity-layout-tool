import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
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

/** A text action of the header; the inspector's own buttons are icons with a longer name. */
const headerButton = (name: string) => screen.getByRole('button', { name });

const pickFromMenu = (name: string) => {
  fireEvent.contextMenu(screen.getByTestId('cutout-canvas'));
  const menu = within(screen.getByTestId('cutout-context-menu'));
  fireEvent.click(menu.getByRole('button', { name: new RegExp(`^${name}`) }));
};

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

  it('takes one undo step to paste three shapes', () => {
    openWith(trio);
    select('a', 'b', 'c');
    press('c', { ctrlKey: true });
    const before = undoSteps();

    press('v', { ctrlKey: true });

    expect(ids()).toHaveLength(6);
    expect(undoSteps()).toBe(before + 1);
    press('z', { ctrlKey: true });
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  describe.each([
    ['the header', () => fireEvent.click(headerButton('Duplicate'))],
    ['the inspector', () => fireEvent.click(screen.getByLabelText('Duplicate selection'))],
    ['the menu', () => pickFromMenu('Duplicate')],
    ['Ctrl+D', () => press('d', { ctrlKey: true })],
  ])('a duplicate from %s', (_name, duplicate) => {
    it.each([[['a']], [['a', 'b', 'c']]])('of %j lands 2 mm away in one undo step', (picked) => {
      openWith(trio);
      select(...picked);
      const before = undoSteps();

      duplicate();

      const copies = cutouts().slice(3);
      expect(copies.map(({ x, y }) => ({ x, y }))).toEqual(
        picked.map((_id, i) => ({ x: i * 20 + 2, y: 2 }))
      );
      expect([...boardProps().selection]).toEqual(copies.map((c) => c.id));
      expect(undoSteps()).toBe(before + 1);
      press('z', { ctrlKey: true });
      expect(ids()).toEqual(['a', 'b', 'c']);
    });

    it('repeats the offset of a copy that was moved', () => {
      openWith([cutout('a')]);
      select('a');
      duplicate();
      const copy = cutouts()[1].id;
      act(() => store().updateCutout(copy, { x: 30, y: 5 }));

      duplicate();

      expect(cutouts()[2]).toMatchObject({ x: 60, y: 10 });
    });
  });

  describe('delete', () => {
    const locked = cutout('a', { locked: true });

    it.each([
      ['the header', () => fireEvent.click(headerButton('Delete'))],
      ['the inspector', () => fireEvent.click(screen.getByLabelText('Delete selection'))],
      ['the menu', () => pickFromMenu('Delete')],
      ['the Delete key', () => press('Delete')],
    ])('from %s keeps a locked shape, and removes it once unlocked', (_name, remove) => {
      openWith([locked]);
      select('a');
      const before = undoSteps();

      remove();
      expect(ids()).toEqual(['a']);
      expect(undoSteps()).toBe(before);

      act(() => store().unlockCutouts(['a']));
      const unlocked = undoSteps();
      remove();
      expect(ids()).toEqual([]);
      expect(undoSteps()).toBe(unlocked + 1);
    });

    it('is off in the header and the inspector while every selected shape is locked', () => {
      openWith([locked, cutout('b', { x: 20, locked: true }), cutout('c', { x: 40 })]);

      select('a');
      expect(headerButton('Delete')).toBeDisabled();
      expect(screen.getByLabelText('Delete selection')).toBeDisabled();
      select('a', 'b');
      expect(screen.getByLabelText('Delete selection')).toBeDisabled();

      select('c');
      expect(headerButton('Delete')).toBeEnabled();
      expect(screen.getByLabelText('Delete selection')).toBeEnabled();
    });

    it.each([
      ['the inspector', () => fireEvent.click(screen.getByLabelText('Delete selection'))],
      ['the menu', () => pickFromMenu('Delete')],
      ['the Delete key', () => press('Delete')],
    ])(
      'from %s takes only the unlocked shapes of a selection, in one undo step',
      (_name, remove) => {
        openWith([locked, cutout('b', { x: 20 }), cutout('c', { x: 40 })]);
        select('a', 'b', 'c');
        const before = undoSteps();

        remove();

        expect(ids()).toEqual(['a']);
        expect(undoSteps()).toBe(before + 1);
        press('z', { ctrlKey: true });
        expect(ids()).toEqual(['a', 'b', 'c']);
      }
    );
  });
});
