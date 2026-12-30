import { createElement } from 'react';
import { render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerKeyboard } from '@/features/bin-designer/hooks/useDesignerKeyboard';
import { isKeyClaimed } from '@/features/bin-designer/utils/keyClaims';
import { CutPanel } from '@/shared/components/preview/cutView/CutPanel';
import type { ResolvedCut } from '@/shared/components/preview/cutView/useCut';
import type { InteractionMode } from './useCutoutInteraction';
import { useCutoutKeyboardShortcuts } from './useCutoutKeyboardShortcuts';

const view = {
  onCameraPreset: vi.fn(),
  onResetView: vi.fn(),
  onToggleWireframe: vi.fn(),
  onToggleXray: vi.fn(),
  onToggleCut: vi.fn(),
  onToggleProjection: vi.fn(),
  onUndo: vi.fn(),
  onRedo: vi.fn(),
};

const editor = {
  selection: new Set<string>(),
  cutouts: [],
  deleteSelected: vi.fn(),
  deselectAll: vi.fn(),
  selectAll: vi.fn(),
  nudgeSelected: vi.fn(),
  copySelected: vi.fn(),
  pasteFromClipboard: vi.fn(() => false),
  duplicateSelected: vi.fn(),
  undoWithToast: vi.fn(),
  redoWithToast: vi.fn(),
  onUpdate: vi.fn(),
  setPreview: vi.fn(),
  setActiveGuides: vi.fn(),
  setDrawingPreview: vi.fn(),
  setPathDrawingPreview: vi.fn(),
  setMode: vi.fn(),
  setSegmentHover: vi.fn(),
  setSelection: vi.fn(),
};

const IDLE: InteractionMode = { type: 'idle' };
const DRAWING = {
  type: 'path-drawing',
  points: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ],
} as unknown as InteractionMode;

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
});

/** Either one can listen first: the editor listens again on every selection change. */
describe.each(['the 3D view', 'the editor'])(
  'cutout editor keys when %s listens first',
  (first) => {
    const open = (mode: InteractionMode) => {
      const showEditor = () => renderHook(() => useCutoutKeyboardShortcuts({ ...editor, mode }));
      if (first === 'the editor') showEditor();
      renderHook(() => useDesignerKeyboard(view));
      if (first === 'the 3D view') showEditor();
    };

    it('picks a tool without moving the 3D view', () => {
      open(IDLE);
      press('p');
      expect(editor.setMode).toHaveBeenCalledWith({ type: 'placing', shape: 'path' });
      press('r');
      expect(editor.setMode).toHaveBeenCalledWith({ type: 'placing', shape: 'rectangle' });
      expect(view.onToggleProjection).not.toHaveBeenCalled();
      expect(view.onResetView).not.toHaveBeenCalled();
    });

    it('undoes and redoes one step', () => {
      open(IDLE);
      press('z', { ctrlKey: true });
      press('z', { ctrlKey: true, shiftKey: true });
      expect(editor.undoWithToast).toHaveBeenCalledOnce();
      expect(editor.redoWithToast).toHaveBeenCalledOnce();
      expect(view.onUndo).not.toHaveBeenCalled();
      expect(view.onRedo).not.toHaveBeenCalled();
    });

    it('takes back a point of the path being drawn, and no finished cutout', () => {
      open(DRAWING);
      press('z', { metaKey: true });
      expect(editor.setMode).toHaveBeenCalledWith({
        type: 'path-drawing',
        points: [{ x: 0, y: 0 }],
      });
      expect(view.onUndo).not.toHaveBeenCalled();
      expect(editor.undoWithToast).not.toHaveBeenCalled();
    });

    it.each([
      ['y', {}],
      ['z', { shiftKey: true }],
    ])('keeps redo (%s) from the view and the browser while a path is drawn', (key, init) => {
      open(DRAWING);
      expect(press(key, { metaKey: true, ...init }).defaultPrevented).toBe(true);
      expect(view.onRedo).not.toHaveBeenCalled();
      expect(editor.redoWithToast).not.toHaveBeenCalled();
    });

    it('leaves the 3D view its keys while the points of a path are edited', () => {
      open({ type: 'vertex-editing', cutoutId: 'c1' } as unknown as InteractionMode);
      press('r');
      press('p');
      expect(view.onResetView).toHaveBeenCalledOnce();
      expect(view.onToggleProjection).toHaveBeenCalledOnce();
    });

    it('leaves the 3D view a capital letter, which picks no tool', () => {
      open(IDLE);
      press('P');
      expect(view.onToggleProjection).toHaveBeenCalledOnce();
      expect(editor.setMode).not.toHaveBeenCalled();
    });

    it('leaves the 3D view the keys that the editor does not use', () => {
      open(IDLE);
      press('x');
      press('3');
      expect(view.onToggleXray).toHaveBeenCalledOnce();
      expect(view.onCameraPreset).toHaveBeenCalledWith('top');
    });

    it('still undoes from a focused switch, whose keys the editor leaves alone', () => {
      open(IDLE);
      const toggle = document.body.appendChild(document.createElement('button'));
      toggle.setAttribute('role', 'switch');
      press('z', { ctrlKey: true }, toggle);
      toggle.remove();
      expect(view.onUndo).toHaveBeenCalledOnce();
    });

    describe('with the focus on a radio', () => {
      const focusRadio = (parent: HTMLElement): HTMLElement => {
        const radio = parent.appendChild(document.createElement('button'));
        radio.setAttribute('role', 'radio');
        return radio;
      };
      const addParent = (attribute: string): HTMLElement => {
        const parent = document.body.appendChild(document.createElement('div'));
        parent.setAttribute(attribute, '');
        return parent;
      };

      afterEach(() => document.body.replaceChildren());

      it('of the editor, keeps its shortcuts from the 3D view', () => {
        open(IDLE);
        const radio = focusRadio(addParent('data-cutout-editor'));
        press('s', {}, radio);
        press('z', { ctrlKey: true }, radio);
        press('Escape', {}, radio);
        expect(editor.setMode).toHaveBeenCalledWith({ type: 'placing', shape: 'slot' });
        expect(editor.undoWithToast).toHaveBeenCalledOnce();
        expect(editor.deselectAll).toHaveBeenCalledOnce();
        expect(view.onToggleCut).not.toHaveBeenCalled();
        expect(view.onUndo).not.toHaveBeenCalled();
      });

      it('outside the editor, leaves every key alone', () => {
        open(IDLE);
        const radio = focusRadio(document.body);
        for (const key of ['Delete', 'Escape', 's', 'ArrowLeft']) press(key, {}, radio);
        press('z', { ctrlKey: true }, radio);
        expect(editor.setMode).not.toHaveBeenCalled();
        expect(editor.deselectAll).not.toHaveBeenCalled();
        expect(editor.undoWithToast).not.toHaveBeenCalled();
        expect(view.onToggleCut).toHaveBeenCalledOnce();
        expect(view.onUndo).toHaveBeenCalledOnce();
      });
    });
  }
);

it('gives the 3D view its keys back when the editor closes', () => {
  renderHook(() => useDesignerKeyboard(view));
  const { unmount } = renderHook(() => useCutoutKeyboardShortcuts({ ...editor, mode: IDLE }));
  press('p');
  expect(view.onToggleProjection).not.toHaveBeenCalled();
  unmount();
  press('p');
  expect(view.onToggleProjection).toHaveBeenCalledOnce();
});

it('gives up its keys while the design is locked', () => {
  const locked = document.body.appendChild(document.createElement('div'));
  locked.setAttribute('inert', '');
  const board = locked.appendChild(document.createElement('div'));
  renderHook(() => useDesignerKeyboard(view));
  renderHook(() =>
    useCutoutKeyboardShortcuts({ ...editor, mode: IDLE, scope: { current: board } })
  );
  press('p');
  press('z', { ctrlKey: true });
  locked.remove();
  expect(view.onToggleProjection).toHaveBeenCalledOnce();
  expect(view.onUndo).toHaveBeenCalledOnce();
  expect(editor.setMode).not.toHaveBeenCalled();
  expect(editor.undoWithToast).not.toHaveBeenCalled();
});

describe('Escape beside an open Cut view panel', () => {
  const cut: ResolvedCut = {
    placement: { axis: 'y', offsetMm: null, flipped: false },
    range: { min: 0, max: 84 },
    offsetMm: 21,
    centerMm: 42,
    plane: { normal: { x: 0, y: 1, z: 0 }, constant: 21 },
  };
  const closePanel = vi.fn();
  const open = (over: Partial<typeof editor> & { mode: InteractionMode }) => {
    const ownsKey = (e: KeyboardEvent): boolean => !isKeyClaimed(e);
    const props = { cut, ownsKey, onChange: vi.fn(), onTurnOff: vi.fn(), onDone: closePanel };
    render(createElement(CutPanel, props));
    renderHook(() => useCutoutKeyboardShortcuts({ ...editor, ...over }));
  };

  it.each([
    ['a path that is being drawn', { mode: DRAWING }],
    ['the points of a path', { mode: { type: 'vertex-editing', cutoutId: 'c1' } }],
    ['a drag', { mode: { type: 'dragging' } }],
  ])('ends %s and leaves the panel open', (_, over) => {
    open({ cutouts: [{ id: 'c1' }], ...over } as unknown as Parameters<typeof open>[0]);
    press('Escape');
    expect(editor.setMode).toHaveBeenCalledWith({ type: 'idle' });
    expect(closePanel).not.toHaveBeenCalled();
  });

  it('clears a selection and leaves the panel open', () => {
    open({ mode: IDLE, selection: new Set(['c1']) });
    press('Escape');
    expect(editor.deselectAll).toHaveBeenCalledOnce();
    expect(closePanel).not.toHaveBeenCalled();
  });

  it('closes the panel when the editor has nothing to end', () => {
    open({ mode: IDLE });
    press('Escape');
    expect(closePanel).toHaveBeenCalledOnce();
  });
});
