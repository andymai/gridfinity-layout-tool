import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ComponentType } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { useCutoutSelection, useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import type { CutoutCanvas3DProps } from '../panel/CutoutsSection/renderer';
import { CutoutWorkspace } from './CutoutWorkspace';
import type * as InspectorDockModule from './InspectorDock';
import type * as ShapeListModule from './ShapeList';

const board = vi.hoisted(() => vi.fn<(props: CutoutCanvas3DProps) => void>());
const { shapeList, inspector, counted } = vi.hoisted(() => ({
  shapeList: vi.fn(),
  inspector: vi.fn(),
  counted: <P extends object>(Real: ComponentType<P>, onRender: () => void) =>
    function Counted(props: P) {
      onRender();
      return <Real {...props} />;
    },
}));

vi.mock('../panel/CutoutsSection/renderer', () => ({
  CutoutCanvas3D: (props: CutoutCanvas3DProps) => {
    board(props);
    return <div data-testid="cutout-canvas" />;
  },
}));

vi.mock('./ShapeList', async (load) => {
  const real = await load<typeof ShapeListModule>();
  return { ...real, ShapeList: counted(real.ShapeList, shapeList) };
});

vi.mock('./InspectorDock', async (load) => {
  const real = await load<typeof InspectorDockModule>();
  return { ...real, InspectorDock: counted(real.InspectorDock, inspector) };
});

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

const boardProps = (): CutoutCanvas3DProps => {
  const props = board.mock.lastCall?.[0];
  if (!props) throw new Error('the board has not rendered');
  return props;
};

const openWith = (shapes: readonly Cutout[]) => {
  store().setCutoutEditorOpen(true);
  for (const shape of shapes) store().addCutout(shape);
  return render(<CutoutWorkspace />);
};

const select = (...shapeIds: string[]) =>
  act(() => shapeIds.forEach((id, i) => boardProps().onSelectCutout(id, i > 0)));

const press = (key: string, modifiers: KeyboardEventInit = {}) =>
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, ...modifiers })));

// By its exact name: the icon buttons of the inspector have the same word in a longer one.
const headerButton = (name: string) => screen.getByRole('button', { name });

const menuItem = (name: string) => {
  fireEvent.contextMenu(screen.getByTestId('cutout-canvas'));
  const menu = within(screen.getByTestId('cutout-context-menu'));
  return menu.getByRole('button', { name: new RegExp(`^${name}`) });
};
const pickFromMenu = (name: string) => fireEvent.click(menuItem(name));

const stackedX = () =>
  [...cutouts()].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)).map((c) => c.x);

const trio = [cutout('a'), cutout('b', { x: 20 }), cutout('c', { x: 40 })];

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useCutoutSelection.setState(useCutoutSelection.getInitialState());
  board.mockClear();
});

describe('CutoutWorkspace', () => {
  it('shows the shapes of the bin on the board', () => {
    openWith(trio);

    expect(screen.getByTestId('cutout-canvas')).toBeInTheDocument();
    expect(boardProps().cutouts.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('shows where the pointer is without drawing the rest of the editor again', () => {
    openWith(trio);
    const { onPointerMove } = boardProps();
    const parts = [board, shapeList, inspector];
    for (const part of parts) {
      expect(part).toHaveBeenCalled();
      part.mockClear();
    }
    expect(screen.queryByText(/^X: /)).not.toBeInTheDocument();

    for (let i = 1; i <= 60; i++) {
      act(() => onPointerMove(i, i / 2, new PointerEvent('pointermove')));
    }

    expect(screen.getByText(/^X: /).textContent).toBe('X: 60.0 \u00a0 Y: 30.0');
    expect(parts.map((part) => part.mock.calls.length)).toEqual([0, 0, 0]);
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

    it('goes on top of the stack, in the order of its sources', () => {
      openWith([
        cutout('a', { zIndex: 5 }),
        cutout('b', { x: 20, zIndex: 0 }),
        cutout('c', { x: 40, zIndex: 6 }),
      ]);
      select('a', 'b');

      duplicate();

      expect(stackedX()).toEqual([20, 0, 40, 22, 2]);
      expect(new Set(cutouts().map((c) => c.zIndex)).size).toBe(5);
    });

    it('of a group flush with the wall keeps the size of the group', () => {
      store().setParams({ width: 2, depth: 2 });
      openWith([
        cutout('handle', { groupId: 'g', x: 25.1, y: 24, width: 44, depth: 8 }),
        cutout('head', { groupId: 'g', x: 67.1, y: 18, width: 14, depth: 20 }),
      ]);
      expect(boardProps().binWidth).toBeCloseTo(81.1);
      select('handle');

      duplicate();

      const [handle, head] = cutouts().slice(2);
      expect(head.x - handle.x).toBeCloseTo(42, 9);
      expect([handle.y, head.y]).toEqual([26, 20]);
    });

    it('in the corner of the board always shows, also after more clicks', () => {
      store().setParams({ width: 2, depth: 2 });
      openWith([cutout('a', { x: 71.1, y: 71.1 })]);
      select('a');

      duplicate();
      duplicate();
      duplicate();

      expect(cutouts().map((c) => c.x)).toEqual(
        [71.1, 69.1, 67.1, 65.1].map((x) => expect.closeTo(x, 9))
      );
    });

    it('checks an imported STL by its outline on a custom bin shape', () => {
      const at = (x: number, y: number) => ({ x, y });
      const outlines = [[at(0, 0), at(60, 0), at(60, 30), at(30, 30), at(30, 60), at(0, 60)]];
      store().setParams({
        width: 2,
        depth: 2,
        cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
        meshAssets: {
          m1: {
            name: 'tool',
            data: '',
            triangleCount: 0,
            sizeMm: { x: 60, y: 60, z: 5 },
            outlines,
          },
        },
      });
      openWith([cutout('l', { shape: 'mesh', meshId: 'm1', x: 1, y: 1, width: 60, depth: 60 })]);
      select('l');

      duplicate();

      expect(cutouts().map(({ x, y }) => ({ x, y }))).toEqual([at(1, 1), at(3, 3)]);
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it('inside an open group leaves the group, so the copy can be centered', () => {
      openWith([cutout('a', { groupId: 'g' }), cutout('b', { x: 20, groupId: 'g' })]);
      act(() => boardProps().onDoubleClickCutout('a'));
      act(() => boardProps().onDoubleClickCutout('a'));
      expect(useCutoutSelection.getState().groupContext).toEqual(['g']);
      expect([...boardProps().selection]).toEqual(['a']);

      duplicate();
      expect(cutouts()[2]).toMatchObject({ x: 2, y: 2 });
      pickFromMenu('Center in bin');

      const centered = boardProps().binWidth / 2 - 5;
      expect(cutouts().map((c) => c.x)).toEqual([0, 20, expect.closeTo(centered)]);
      expect(useCutoutSelection.getState().groupContext).toEqual([]);
    });
  });

  describe('while the points of a path are open', () => {
    const at = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = cutout('p', { shape: 'path', path: [at(0, 0), at(10, 0), at(10, 10), at(0, 10)] });
    const openPoints = () => {
      act(() => boardProps().onDoubleClickCutout('p'));
      expect(boardProps().mode.type).toBe('vertex-editing');
    };

    it.each([
      ['a duplicate from the header', () => fireEvent.click(headerButton('Duplicate'))],
      [
        'a duplicate from the inspector',
        () => fireEvent.click(screen.getByLabelText('Duplicate selection')),
      ],
      ['a duplicate from the menu', () => pickFromMenu('Duplicate')],
      ['a paste from the menu', () => pickFromMenu('Paste')],
    ])('%s closes them and selects the copy', (_name, add) => {
      openWith([path]);
      select('p');
      press('c', { ctrlKey: true });
      openPoints();

      add();

      expect(cutouts()).toHaveLength(2);
      expect([...boardProps().selection]).toEqual([cutouts()[1].id]);
      expect(boardProps().mode.type).toBe('idle');
    });

    it('a delete of the path closes them, so the keys work again', () => {
      openWith([path, cutout('b', { x: 20 })]);
      openPoints();

      fireEvent.click(headerButton('Delete'));

      expect(ids()).toEqual(['b']);
      expect(boardProps().mode.type).toBe('idle');
      press('a', { ctrlKey: true });
      expect([...boardProps().selection]).toEqual(['b']);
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

    it('is off in the header, the inspector and the menu while every selected shape is locked', () => {
      openWith([locked, cutout('b', { x: 20, locked: true }), cutout('c', { x: 40 })]);

      select('a');
      expect(headerButton('Delete')).toBeDisabled();
      expect(screen.getByLabelText('Delete selection')).toBeDisabled();
      expect(menuItem('Delete')).toBeDisabled();
      select('a', 'b');
      expect(screen.getByLabelText('Delete selection')).toBeDisabled();
      expect(menuItem('Delete')).toBeDisabled();

      select('c');
      expect(headerButton('Delete')).toBeEnabled();
      expect(screen.getByLabelText('Delete selection')).toBeEnabled();
      expect(menuItem('Delete')).toBeEnabled();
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
