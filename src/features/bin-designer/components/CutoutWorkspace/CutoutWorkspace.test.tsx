import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ComponentType } from 'react';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useToastStore } from '@/core/store/toast';
import { useCutoutSelection, useDesignerStore } from '@/features/bin-designer/store';
import type {
  Cutout,
  CutoutArrayConfig,
  CutoutTarget,
  PathPoint,
} from '@/features/bin-designer/types';
import {
  syncCutoutQuickstartFlags,
  useCutoutQuickstart,
} from '@/features/bin-designer/hooks/useCutoutQuickstart';
import { startScan, startToolSet } from '@/features/bin-designer/utils/startScan';
import type * as PostHogModule from '@/shared/analytics/posthog';
import { resetAllStores } from '@/test/testUtils';
import type { CutoutCanvas3DProps } from '../panel/CutoutsSection/renderer';
import type * as RendererModule from '@/features/bin-designer/components/panel/CutoutsSection/renderer';
import { detectWebGL, resetWebGLDetectionCacheForTests } from '@/shared/webgl/detectWebGL';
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

const trackEvent = vi.hoisted(() =>
  vi.fn<(name: string, properties?: Record<string, unknown>) => void>()
);

vi.mock('@/shared/analytics/posthog', async (load) => ({
  ...(await load<typeof PostHogModule>()),
  trackEvent,
}));

const realBoard = vi.hoisted(() => ({ on: false }));

vi.mock('@/features/bin-designer/components/panel/CutoutsSection/renderer', async (load) => {
  const real = await load<typeof RendererModule>();
  return {
    CutoutCanvas3D: (props: CutoutCanvas3DProps) => {
      board(props);
      if (realBoard.on) return <real.CutoutCanvas3D {...props} />;
      return <div data-testid="cutout-canvas" />;
    },
  };
});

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

const outline = (width: number, depth: number): PathPoint[] =>
  [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: depth },
    { x: 0, y: depth },
  ].map((corner) => ({ ...corner, handleIn: null, handleOut: null, symmetric: false }));

const store = () => useDesignerStore.getState();
const cutouts = () => store().params.cutouts;
const ids = () => cutouts().map((c) => c.id);
const undoSteps = () => store().history.past.length;

const boardProps = (): CutoutCanvas3DProps => {
  const props = board.mock.lastCall?.[0];
  if (!props) throw new Error('the board has not rendered');
  return props;
};

const openWith = (shapes: readonly Cutout[], target: CutoutTarget = 'bin') => {
  store().setCutoutEditorOpen(true, target);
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

const events = (name: string) =>
  trackEvent.mock.calls.filter(([event]) => event === name).map(([, properties]) => properties);

const toasts = () =>
  useToastStore.getState().toasts.map(({ message, type }) => ({ message, type }));

const setLiddedBin = () => {
  const { lid } = store().params;
  store().setParams({ width: 2, depth: 2, lid: { ...lid, enabled: true } });
};

const trio = [cutout('a'), cutout('b', { x: 20 }), cutout('c', { x: 40 })];

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useCutoutSelection.setState(useCutoutSelection.getInitialState());
  board.mockClear();
  trackEvent.mockClear();
});

describe('CutoutWorkspace', () => {
  it('opens a group on a double-click whose first press moves the board', () => {
    openWith([cutout('a', { groupId: 'g' }), cutout('b', { groupId: 'g', x: 20 })]);
    act(() => boardProps().onBackgroundPointerDown(50, 50, new PointerEvent('pointerdown')));
    act(() => boardProps().onPointerUp());
    const canvas = screen.getByTestId('cutout-canvas');

    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    act(() => boardProps().onSelectCutout('a', false));
    expect(screen.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    act(() => boardProps().onBackgroundPointerDown(5, 50, new PointerEvent('pointerdown')));

    expect(useCutoutSelection.getState().groupContext).toEqual(['g']);
    expect([...boardProps().selection]).toEqual(['a']);
  });

  it('opens the shape under the first press when the second press hits a neighbor', () => {
    openWith([cutout('a', { groupId: 'g' }), cutout('b', { groupId: 'g', x: 20 })]);
    act(() => boardProps().onBackgroundPointerDown(50, 50, new PointerEvent('pointerdown')));
    act(() => boardProps().onPointerUp());
    const canvas = screen.getByTestId('cutout-canvas');

    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    act(() => boardProps().onSelectCutout('a', false));
    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    act(() => boardProps().onSelectCutout('b', false));
    act(() => boardProps().onDoubleClickCutout('b'));

    expect(useCutoutSelection.getState().groupContext).toEqual(['g']);
    expect([...boardProps().selection]).toEqual(['a']);
  });

  it.each([
    ['Space is held', { key: ' ', code: 'Space' }],
    ['a drawing tool is on', { key: 'c' }],
  ])('opens nothing on a second press on the board while %s', (_name, key) => {
    openWith([cutout('a', { groupId: 'g' }), cutout('b', { groupId: 'g', x: 20 })]);
    act(() => boardProps().onBackgroundPointerDown(50, 50, new PointerEvent('pointerdown')));
    act(() => boardProps().onPointerUp());
    const canvas = screen.getByTestId('cutout-canvas');

    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    act(() => boardProps().onSelectCutout('a', false));
    fireEvent.keyDown(document.body, key);
    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    act(() => boardProps().onBackgroundPointerDown(5, 50, new PointerEvent('pointerdown')));

    expect(useCutoutSelection.getState().groupContext).toEqual([]);
  });

  describe('without WebGL', () => {
    beforeEach(() => {
      realBoard.on = true;
      resetWebGLDetectionCacheForTests();
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 400, 300)
      );
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      realBoard.on = false;
      vi.restoreAllMocks();
      resetWebGLDetectionCacheForTests();
    });

    it('keeps the button that closes the editor', async () => {
      openWith([cutout('a')]);

      expect(await screen.findByText("Your browser couldn't load 3D rendering")).toBeVisible();
      fireEvent.click(headerButton('Done'));
      expect(store().ui.cutoutEditorOpen).toBe(false);
      expect(ids()).toEqual(['a']);
    });

    it('leaves the drawing hint off an empty board', async () => {
      openWith([]);

      expect(await screen.findByText("Your browser couldn't load 3D rendering")).toBeVisible();
      expect(screen.queryByText('Drag to draw a cutout shape')).toBeNull();
    });
  });

  describe('when the canvas cannot get a context after the probe passed', () => {
    beforeEach(() => {
      realBoard.on = true;
      resetWebGLDetectionCacheForTests();
      detectWebGL();
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 400, 300)
      );
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      realBoard.on = false;
      vi.restoreAllMocks();
      resetWebGLDetectionCacheForTests();
    });

    it('leaves the drawing hint off an empty board', async () => {
      openWith([]);

      expect(await screen.findByText("Your browser couldn't load 3D rendering")).toBeVisible();
      expect(screen.queryByText('Drag to draw a cutout shape')).toBeNull();
    });
  });

  describe('opened on a divided bin by the scan link or Add a tool set', () => {
    beforeEach(() => store().setCompartmentGrid(3, 2));

    const openings: ReadonlyArray<readonly [string, () => void]> = [
      ['scan', () => startScan('interior_link')],
      ['tool set', startToolSet],
    ];

    it.each(openings)('gives the bin back when the %s window is cancelled', (_name, open) => {
      const { params, history } = store();
      open();
      render(<CutoutWorkspace />);

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(store().params).toEqual(params);
      expect(undoSteps()).toBe(history.past.length);
      expect(store().ui.cutoutEditorOpen).toBe(false);
      expect(store().ui.scanDialogSource).toBeNull();
      expect(store().ui.toolSetDialog).toBeNull();
    });

    it('keeps a tool set that was added', () => {
      startToolSet();
      render(<CutoutWorkspace />);

      fireEvent.click(screen.getByRole('button', { name: 'Add set' }));

      expect(store().ui.toolSetDialog).toBeNull();
      expect(store().ui.cutoutEditorOpen).toBe(true);
      expect(store().params.style).toBe('solid');
      expect(cutouts().length).toBeGreaterThan(0);
    });

    it('keeps a tool that was scanned', async () => {
      startScan('interior_link');
      render(<CutoutWorkspace />);
      const input = document.querySelector('input[type="file"][accept*="svg"]');
      if (!input) throw new Error('the scan window has no upload');
      const svg =
        '<svg viewBox="0 0 30 20" data-scan-units="mm"><path d="M 0 0 L 30 0 L 30 20 L 0 20 Z"/></svg>';
      fireEvent.change(input, {
        target: { files: [new File([svg], 'scan.svg', { type: 'image/svg+xml' })] },
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Add to bin' }));

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));

      expect(store().ui.scanDialogSource).toBeNull();
      expect(store().ui.cutoutEditorOpen).toBe(true);
      expect(store().params.style).toBe('solid');
      expect(cutouts()).toHaveLength(1);
    });
  });

  describe('the tool set window on a first visit', () => {
    beforeEach(() => {
      syncCutoutQuickstartFlags();
      const base = { ...store().params.base, solid: true };
      store().setParams({ style: 'solid', base });
    });

    afterEach(() => {
      localStorage.clear();
      act(syncCutoutQuickstartFlags);
    });

    const tip = () => screen.queryByRole('dialog', { name: 'Cutout editor' });
    const toolSetWindow = () => screen.getByRole('dialog', { name: 'Add a tool set' });

    const openings: ReadonlyArray<readonly [string, () => void]> = [
      [
        'the panel',
        () => {
          startToolSet();
          render(<CutoutWorkspace />);
        },
      ],
      [
        'the toolbar',
        () => {
          openWith([]);
          expect(tip()).toBeInTheDocument();
          fireEvent.click(headerButton('Add a tool set'));
        },
      ],
    ];

    describe.each(openings)('opened from %s', (_name, open) => {
      it('has the focus and keeps Tab, with no tip', async () => {
        open();

        expect(tip()).toBeNull();
        expect(toolSetWindow()).toContainElement(document.activeElement as HTMLElement);

        const user = userEvent.setup();
        const start = document.activeElement;
        await user.tab();
        expect(document.activeElement).not.toBe(start);
        expect(toolSetWindow()).toContainElement(document.activeElement as HTMLElement);

        within(toolSetWindow()).getByRole('button', { name: 'Add set' }).focus();
        await user.tab();
        expect(toolSetWindow()).toContainElement(document.activeElement as HTMLElement);
      });

      it.each<readonly [string, () => Promise<unknown>]>([
        ['Escape', () => userEvent.keyboard('{Escape}')],
        ['Cancel', () => userEvent.click(headerButton('Cancel'))],
        ['a set that was added', () => userEvent.click(headerButton('Add set'))],
      ])('gives way to the tip, not yet seen, after %s', async (_how, close) => {
        open();

        await close();

        expect(store().ui.toolSetDialog).toBeNull();
        expect(store().ui.cutoutEditorOpen).toBe(true);
        expect(localStorage.getItem('gridfinity-cutout-quickstart-seen')).toBeNull();
        expect(tip()).toContainElement(document.activeElement as HTMLElement);

        fireEvent.click(headerButton('Got it'));
        expect(tip()).toBeNull();
        fireEvent.click(headerButton('Add a tool set'));
        fireEvent.click(headerButton('Cancel'));
        expect(tip()).toBeNull();
      });
    });
  });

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
      pickFromMenu('Center in bin$');

      const centered = boardProps().binWidth / 2 - 5;
      expect(cutouts().map((c) => c.x)).toEqual([0, 20, expect.closeTo(centered)]);
      expect(useCutoutSelection.getState().groupContext).toEqual([]);
    });
  });

  describe('while the points of a path are open', () => {
    const path = cutout('p', { shape: 'path', path: outline(10, 10) });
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

  describe('with the focus on an option of the inspector', () => {
    const labelled = cutout('a', {
      x: 60,
      y: 45,
      width: 40,
      depth: 20,
      label: 'M4',
      engraveLabel: true,
    });

    const openSelected = (shape: Cutout) => {
      const base = { ...store().params.base, solid: true };
      store().setParams({ width: 4, depth: 2, height: 6, style: 'solid', base });
      openWith([shape]);
      // The quick start card takes the first Escape while it shows.
      const { result: quickstart } = renderHook(useCutoutQuickstart);
      act(() => quickstart.current.markQuickstartSeen());
      select(shape.id);
    };

    const option = (group: string, name: string) =>
      within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name });

    const pressFocused = (key: string, modifiers: KeyboardEventInit = {}) =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key, ...modifiers });

    it.each<[keys: string, press: () => boolean, check: () => void]>([
      ['Delete', () => pressFocused('Delete'), () => expect(ids()).toEqual([])],
      ['Escape', () => pressFocused('Escape'), () => expect(boardProps().selection.size).toBe(0)],
      [
        'Ctrl+C',
        () => pressFocused('c', { ctrlKey: true }),
        () => expect(toasts()).toEqual([{ message: 'Copied 1 cutout', type: 'info' }]),
      ],
      [
        'Ctrl+D',
        () => pressFocused('d', { ctrlKey: true }),
        () => expect(cutouts()).toHaveLength(2),
      ],
      [
        'Ctrl+Z',
        () => pressFocused('z', { ctrlKey: true }),
        () => expect(toasts()).toEqual([{ message: 'Undone', type: 'info' }]),
      ],
      [
        'S',
        () => pressFocused('s'),
        () => expect(boardProps().mode).toEqual({ type: 'placing', shape: 'slot' }),
      ],
      ['R', () => pressFocused('r'), () => expect(cutouts()[0].rotation).toBe(90)],
    ])('%s still acts on the board', (_keys, pressKeys, check) => {
      openSelected(labelled);
      const engrave = option('Label type', 'Engrave');
      act(() => engrave.focus());
      fireEvent.click(engrave);
      expect(engrave).toHaveFocus();

      pressKeys();

      check();
    });

    it('the arrow keys change the option and leave the shape where it is', () => {
      openSelected({ ...labelled, labelMode: 'socket', textAnchor: 'top' });
      expect(screen.getByRole('radiogroup', { name: 'Plate width' })).toBeVisible();
      act(() => option('Plate orientation', 'Horizontal').focus());

      // The wall is too near for a vertical plate, so a warning replaces the plate width.
      pressFocused('ArrowRight');
      expect(cutouts()[0].textAngle).toBe(90);
      expect(screen.queryByRole('radiogroup', { name: 'Plate width' })).toBeNull();
      expect(option('Plate orientation', 'Vertical')).toHaveFocus();

      pressFocused('ArrowLeft');
      expect(cutouts()[0]).toMatchObject({ textAngle: 0, x: 60, y: 45 });
      expect(screen.getByRole('radiogroup', { name: 'Plate width' })).toBeVisible();
      expect(option('Plate orientation', 'Horizontal')).toHaveFocus();
    });

    it('the arrow keys leave the shape where it is after a click between the options', () => {
      openSelected(labelled);
      // A click on the edge of the row gives the focus to the row itself.
      act(() => screen.getByRole('radiogroup', { name: 'Label type' }).focus());

      pressFocused('ArrowRight');

      expect(cutouts()[0]).toMatchObject({ labelMode: 'socket', x: 60, y: 45 });
    });
  });

  describe('align and distribute', () => {
    beforeEach(() => store().setParams({ width: 3, depth: 3 }));

    const alignNames = [
      'Align left',
      'Center horizontally',
      'Align right',
      'Align top',
      'Center vertically',
      'Align bottom',
    ];
    const spacingNames = [
      'Distribute horizontally',
      'Distribute vertically',
      'Space centers evenly (horizontal)',
      'Space centers evenly (vertical)',
    ];
    const centerNames = ['Center in bin', 'Center in bin horizontally', 'Center in bin vertically'];

    const arrangeButtons = () =>
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent)
        .filter((name) => /^(align|center|distribute|space)\b/i.test(name));

    // The three centers sit at 5, 30 and 90 along x, and at 5, 20 and 80 along y.
    const mixed = [
      cutout('small', { width: 10, depth: 10 }),
      cutout('large', { x: 10, y: 5, width: 40, depth: 30 }),
      cutout('medium', { x: 80, y: 70, width: 20, depth: 20 }),
    ];
    const large = () => {
      const found = cutouts().find((c) => c.id === 'large');
      if (!found) throw new Error('the large shape is gone');
      return { x: found.x, y: found.y };
    };

    const selections: ReadonlyArray<readonly [string, readonly Cutout[], boolean]> = [
      ['two shapes', trio.slice(0, 2), false],
      ['three shapes', trio, true],
      [
        'a group and two shapes',
        [
          cutout('a', { groupId: 'g' }),
          cutout('b', { x: 12, groupId: 'g' }),
          cutout('c', { x: 40 }),
          cutout('d', { x: 60 }),
        ],
        true,
      ],
    ];

    describe.each([
      ['open', '0'],
      ['closed', '1'],
    ])('with the inspector %s', (_state, collapsed) => {
      beforeEach(() => localStorage.setItem('gridfinity-cutout-inspector-collapsed', collapsed));

      it.each(selections)('offer each action once for %s', (_name, shapes, canSpace) => {
        openWith(shapes);
        select(...shapes.map((c) => c.id));

        expect(arrangeButtons()).toEqual([...alignNames, ...spacingNames, ...centerNames]);
        for (const name of alignNames) expect(headerButton(name)).toBeEnabled();
        for (const name of spacingNames) {
          if (canSpace) expect(headerButton(name)).toBeEnabled();
          else expect(headerButton(name)).toBeDisabled();
        }
      });
    });

    it('are absent for a single shape', () => {
      openWith(trio);
      select('a');

      expect(arrangeButtons()).toEqual([]);
    });

    it.each([
      ['Align left', { x: 0, y: 5 }],
      ['Center horizontally', { x: 30, y: 5 }],
      ['Align right', { x: 60, y: 5 }],
      // y = 0 is the front edge, at the bottom of the board.
      ['Align top', { x: 10, y: 60 }],
      ['Center vertically', { x: 10, y: 30 }],
      ['Align bottom', { x: 10, y: 0 }],
    ])('%s lines up the selection in one undo step', (name, landed) => {
      openWith(mixed);
      select('small', 'large', 'medium');
      const before = undoSteps();

      fireEvent.click(headerButton(name));

      expect(large()).toEqual(landed);
      expect(undoSteps()).toBe(before + 1);
    });

    it.each([
      ['Distribute horizontally', { x: 25, y: 5 }],
      ['Space centers evenly (horizontal)', { x: 27.5, y: 5 }],
      ['Distribute vertically', { x: 10, y: 25 }],
      ['Space centers evenly (vertical)', { x: 10, y: 27.5 }],
    ])('%s places the shape between the outer two in one undo step', (name, landed) => {
      openWith(mixed);
      select('small', 'large', 'medium');
      const before = undoSteps();

      fireEvent.click(headerButton(name));

      expect(large()).toEqual(landed);
      expect(cutouts().filter((c) => c.id !== 'large')).toMatchObject([mixed[0], mixed[2]]);
      expect(undoSteps()).toBe(before + 1);
    });

    it('space the centers of a group as one body', () => {
      openWith([
        cutout('a'),
        cutout('b', { x: 14, groupId: 'g' }),
        cutout('c', { x: 24, groupId: 'g' }),
        cutout('d', { x: 90 }),
      ]);
      select('a', 'b', 'd');

      fireEvent.click(headerButton('Space centers evenly (horizontal)'));

      expect(cutouts().map((c) => c.x)).toEqual([0, 40, 50, 90]);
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

  describe('the tools of the board', () => {
    const shapeTools = ['Rectangle', 'Circle', 'Polygon', 'Slot', 'Trapezoid'];
    const pocketTools = [...shapeTools, 'Knife slot', 'Pen', 'Text', 'Import SVG'];

    const buttonNames = (root: HTMLElement) =>
      within(root)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent);

    // The smallest part of the page that holds both ends of the strip.
    const toolStrip = () => {
      let part = headerButton('Select').parentElement;
      while (part && !within(part).queryByRole('button', { name: 'Snap' })) {
        part = part.parentElement;
      }
      if (!part) throw new Error('the tool strip has not rendered');
      return part;
    };

    it.each<[CutoutTarget, string[]]>([
      ['bin', [...pocketTools, 'Import STL', 'Scan a tool', 'Add a tool set']],
      ['lid', pocketTools],
      ['raised', [...shapeTools, 'Pen', 'Import SVG']],
    ])('%s: the strip offers the shapes and the imports that it can take', (target, tools) => {
      setLiddedBin();
      openWith([], target);

      expect(buttonNames(toolStrip())).toEqual(['Select', ...tools, 'Ruler', 'Snap', '0.5mm']);
    });

    it.each<[CutoutTarget, string, number, number]>([
      // The strip, the header and the empty board each offer the scan.
      ['bin', 'Cutout editor', 3, 1],
      ['lid', 'Cutout editor', 0, 1],
      ['raised', 'Raised shapes', 0, 0],
    ])('%s: the header has its title, the scan and the help', (target, title, scans, help) => {
      localStorage.setItem('gridfinity-cutout-quickstart-seen', 'true');
      setLiddedBin();
      openWith([], target);

      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
      expect(screen.queryAllByRole('button', { name: 'Scan a tool' })).toHaveLength(scans);
      expect(screen.queryAllByRole('button', { name: 'Show help' })).toHaveLength(help);
    });

    it.each<[CutoutTarget, string]>([
      ['bin', 'knifeSlot'],
      ['lid', 'knifeSlot'],
      ['raised', 'rectangle'],
    ])('%s: the knife slot key on an empty board makes the next shape a %s', (target, shape) => {
      setLiddedBin();
      openWith([], target);
      expect(boardProps().mode).toMatchObject({ type: 'placing', shape: 'rectangle' });

      press('k');

      expect(boardProps().mode).toMatchObject({ type: 'placing', shape });
    });

    it.each<[CutoutTarget, boolean]>([
      ['bin', true],
      ['lid', false],
      ['raised', false],
    ])('%s: finger access and a split are on offer: %s', (target, offered) => {
      setLiddedBin();
      openWith([cutout('a', { x: 20, y: 20, width: 30, depth: 30 })], target);

      select('a');

      for (const name of ['Add finger access', 'Split into two depths']) {
        expect(screen.queryAllByText(name)).toHaveLength(offered ? 1 : 0);
      }
    });
  });

  describe('a shape off the board', () => {
    const warning = '1 cutout will be clipped';
    const noGrow = "The bin can't grow far enough to fit these.";
    const fixes = ['Grow bin to 3 × 2', 'Center in bin', 'Bring back in'];
    const offered = () => fixes.filter((name) => screen.queryByRole('button', { name }));
    const marked = () => [...(boardProps().offBoardIds ?? [])];
    const middle = (span: number) => expect.closeTo(span / 2 - 5, 9);

    beforeEach(setLiddedBin);

    it('is marked, and shapes on the board are not', () => {
      openWith([cutout('in'), cutout('out', { x: 100 })]);

      expect(marked()).toEqual(['out']);
      expect(screen.getByRole('alert')).toHaveTextContent(warning);
      expect(offered()).toEqual(fixes);
    });

    it.each<[string, () => { x: number; width: number }]>([
      ['Grow bin to 3 × 2', () => ({ x: 100, width: 3 })],
      ['Center in bin', () => ({ x: middle(boardProps().binWidth), width: 2 })],
      ['Bring back in', () => ({ x: expect.closeTo(boardProps().binWidth - 10, 9), width: 2 })],
    ])('is cleared by "%s" in one undo step', (name, expected) => {
      openWith([cutout('in'), cutout('out', { x: 100 })]);
      const { x, width } = expected();
      const before = { shapes: cutouts(), steps: undoSteps() };

      fireEvent.click(headerButton(name));

      expect(cutouts().map((c) => c.x)).toEqual([0, x]);
      expect(store().params).toMatchObject({ width, depth: 2 });
      expect(marked()).toEqual([]);
      expect(screen.queryByText(warning)).not.toBeInTheDocument();
      expect(undoSteps()).toBe(before.steps + 1);
      press('z', { ctrlKey: true });
      expect(cutouts()).toEqual(before.shapes);
      expect(store().params).toMatchObject({ width: 2, depth: 2 });
      expect(marked()).toEqual(['out']);
    });

    it('grows the bin by a half unit in half grid mode', () => {
      store().toggleHalfGridMode();
      openWith([cutout('out', { x: 85 })]);

      fireEvent.click(headerButton('Grow bin to 2.5 × 2'));

      expect(store().params).toMatchObject({ width: 2.5, depth: 2 });
      expect(marked()).toEqual([]);
    });

    it('past the near edge says that the bin cannot grow to it', () => {
      openWith([cutout('out', { x: -5 })]);

      expect(screen.getByText(noGrow)).toBeInTheDocument();
      expect(offered()).toEqual(['Center in bin', 'Bring back in']);
    });

    it('that is too large to fit anywhere offers no move', () => {
      openWith([cutout('out', { shape: 'path', path: outline(100, 20), width: 100, depth: 20 })]);

      expect(screen.getByRole('alert')).toHaveTextContent(warning);
      expect(offered()).toEqual(['Grow bin to 3 × 2']);
    });

    it('of the lid moves the shape and never grows the bin', () => {
      openWith([cutout('out', { x: 100, y: 30 })], 'lid');

      expect(screen.getByRole('alert')).toHaveTextContent(warning);
      expect(offered()).toEqual(['Center in bin', 'Bring back in']);
      expect(screen.queryByText(noGrow)).not.toBeInTheDocument();
      fireEvent.click(headerButton('Center in bin'));

      const { binWidth, binDepth } = boardProps();
      expect(boardProps().cutouts).toMatchObject([{ x: middle(binWidth), y: middle(binDepth) }]);
      expect(marked()).toEqual([]);
      expect(cutouts()).toEqual([]);
    });
  });

  describe('a repeat', () => {
    const repeat = (overrides: Partial<CutoutArrayConfig> = {}): CutoutArrayConfig => ({
      mode: 'grid',
      cols: 3,
      rows: 1,
      pitchX: 14,
      pitchY: 14,
      count: 6,
      radius: 22,
      startAngle: 0,
      rotateToCenter: true,
      ...overrides,
    });
    const filler = (count: number) =>
      Array.from({ length: count }, (_, i) => cutout(`f${i}`, { width: 2, depth: 2, y: 60 }));
    const placed = () => boardProps().cutouts;
    const flattened = () => events('cutout_repeat_flattened');

    const flattenFromInspector = () => fireEvent.click(headerButton('Flatten to cutouts'));
    const loose = [cutout('m', { array: repeat() })];
    const grouped = ['m', 'n'].map((id, i) =>
      cutout(id, { x: i * 5, groupId: 'g', array: repeat({ cols: 2, pitchX: 20 }) })
    );

    // Each adds two shapes to the board.
    const routes: [string, Cutout[], () => void, { copies: number; x: number[] }][] = [
      ['the inspector', loose, flattenFromInspector, { copies: 3, x: [0, 14, 28] }],
      ['the menu', loose, () => pickFromMenu('Flatten to cutouts'), { copies: 3, x: [0, 14, 28] }],
      ['a whole group', grouped, flattenFromInspector, { copies: 2, x: [0, 5, 20, 25] }],
    ];
    const boards: [CutoutTarget, number, string][] = [
      ['lid', 24, 'Not enough room to flatten this repeat. A lid holds at most 24.'],
      [
        'raised',
        64,
        'Not enough room to flatten this repeat. A bin holds at most 64 raised shapes.',
      ],
    ];

    beforeEach(setLiddedBin);

    describe.each(routes)('flattened from %s', (_name, shapes, flatten, { copies, x }) => {
      it('becomes separate shapes in one undo step', () => {
        openWith(shapes);
        select('m');
        const before = { shapes: cutouts(), steps: undoSteps() };

        flatten();

        expect(cutouts().map((c) => c.x)).toEqual(x);
        expect(cutouts().filter((c) => c.array)).toEqual([]);
        expect(flattened()).toEqual([{ mode: 'grid', instances: copies }]);
        expect(toasts()).toEqual([]);
        expect(undoSteps()).toBe(before.steps + 1);
        press('z', { ctrlKey: true });
        expect(cutouts()).toEqual(before.shapes);
      });

      it.each(boards)('fills the %s board to its limit of %i', (target, max) => {
        openWith([...shapes, ...filler(max - shapes.length - 2)], target);
        select('m');
        const before = undoSteps();

        flatten();

        expect(placed()).toHaveLength(max);
        expect(flattened()).toHaveLength(1);
        expect(toasts()).toEqual([]);
        expect(undoSteps()).toBe(before + 1);
      });

      it.each(boards)('is refused whole when the %s board has no room', (target, max, message) => {
        openWith([...shapes, ...filler(max - shapes.length - 1)], target);
        select('m');
        const before = { shapes: placed(), steps: undoSteps() };

        flatten();

        expect(placed()).toEqual(before.shapes);
        expect(toasts()).toEqual([{ message, type: 'error' }]);
        expect(flattened()).toEqual([]);
        expect(undoSteps()).toBe(before.steps);
      });
    });

    it('of a container counts its own copies, not those of another loose shape', () => {
      const parts = ['m', 'n'].map((id, i) =>
        cutout(id, { x: i * 12, parentGroups: ['g'], array: repeat({ cols: 2, pitchX: 30 }) })
      );
      const ring = cutout('ring', { x: 60, y: 35, array: repeat({ mode: 'radial' }) });
      openWith([ring, ...parts]);
      select('m');
      expect([...boardProps().selection]).toEqual(['m', 'n']);
      const before = cutouts();

      flattenFromInspector();

      expect(flattened()).toEqual([{ mode: 'grid', instances: 2 }]);
      expect(cutouts().filter((c) => c.array)).toEqual([before[0]]);
      expect(cutouts()).toHaveLength(5);
    });

    it('of a group inside an open container leaves the rest of the container alone', () => {
      const inner = grouped.map((c) => ({ ...c, parentGroups: ['box'] }));
      const beside = cutout('beside', { y: 40, parentGroups: ['box'] });
      openWith([...inner, beside]);
      act(() => boardProps().onDoubleClickCutout('m'));
      expect(useCutoutSelection.getState().groupContext).toEqual(['box']);
      expect([...boardProps().selection]).toEqual(['m', 'n']);
      const before = cutouts();

      flattenFromInspector();

      expect(flattened()).toEqual([{ mode: 'grid', instances: 2 }]);
      expect(cutouts().filter((c) => c.y === 0)).toHaveLength(4);
      expect(cutouts().filter((c) => c.y === 40)).toEqual([before[2]]);
    });

    describe('from Ctrl+Shift+D', () => {
      const makeRepeat = () => press('D', { ctrlKey: true, shiftKey: true });
      const created = () => events('cutout_repeat_created');
      const merged = () => events('cutout_repeat_merged');
      const row = [cutout('a'), cutout('b', { x: 30 }), cutout('c', { x: 60 })];
      // Oblong, because a square board hides a width and a depth that are swapped.
      const setBinSize = (width: number, depth: number) => store().setParams({ width, depth });

      it('gives one shape the default repeat in one undo step', () => {
        openWith([cutout('a')]);
        select('a');
        const before = { shapes: cutouts(), steps: undoSteps() };

        makeRepeat();

        expect(cutouts()[0].array).toEqual(repeat({ rows: 2 }));
        expect(created()).toEqual([{ source: 'shortcut', mode: 'grid', instances: 6 }]);
        expect(undoSteps()).toBe(before.steps + 1);
        press('z', { ctrlKey: true });
        expect(cutouts()).toEqual(before.shapes);
      });

      it('acts on the shapes that are selected and drawn now', () => {
        openWith([cutout('a'), cutout('b', { y: 40 })]);
        select('a');
        select('b');
        act(() => store().updateCutout('b', { width: 20 }));

        makeRepeat();

        expect(cutouts().map((c) => c.array?.pitchX)).toEqual([undefined, 24]);
      });

      it.each<CutoutTarget>(['bin', 'lid', 'raised'])(
        'on the %s board keeps to the columns and the rows that fit',
        (target) => {
          setBinSize(1, 3);
          openWith([], target);
          const { binWidth } = boardProps();
          act(() => void store().addCutout(cutout('a', { x: binWidth - 25, y: 60 })));
          select('a');

          makeRepeat();

          expect(placed()[0].array).toMatchObject({ cols: 2, rows: 2 });
          expect(created()).toEqual([{ source: 'shortcut', mode: 'grid', instances: 4 }]);
        }
      );

      it.each<[string, Cutout[]]>([
        ['already repeats', loose],
        ['has no room for a second copy', [cutout('m', { width: 75, depth: 75 })]],
        ['belongs to a group', [cutout('m', { groupId: 'g' })]],
        ['is a set without a pattern', [row[0], row[1], cutout('m', { x: 50, y: 33 })]],
      ])('changes nothing when the selection %s', (_name, shapes) => {
        openWith(shapes);
        select(...shapes.map((c) => c.id));
        const before = { shapes: cutouts(), steps: undoSteps() };

        makeRepeat();

        expect(cutouts()).toEqual(before.shapes);
        expect(undoSteps()).toBe(before.steps);
        expect([...created(), ...merged()]).toEqual([]);
        expect(toasts()).toEqual([]);
      });

      it.each<[string, () => void]>([
        ['shortcut', makeRepeat],
        ['context_menu', () => pickFromMenu('Make repeat')],
      ])('or the menu merges a row of three in one undo step (%s)', (source, merge) => {
        setBinSize(3, 1);
        openWith(row);
        select('a', 'b', 'c');
        const before = { shapes: cutouts(), steps: undoSteps() };

        merge();

        expect(cutouts()).toMatchObject([{ id: 'a', array: { mode: 'grid', cols: 3, rows: 1 } }]);
        expect(merged()).toEqual([{ source, mode: 'grid', count: 3, drift_mm: 0 }]);
        expect(toasts()).toEqual([
          { message: 'Merged 3 cutouts into one repeat', type: 'success' },
        ]);
        expect(undoSteps()).toBe(before.steps + 1);
        press('z', { ctrlKey: true });
        expect(cutouts()).toEqual(before.shapes);
      });
    });
  });
});
