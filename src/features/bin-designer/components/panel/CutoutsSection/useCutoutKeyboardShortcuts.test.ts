import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerKeyboard } from '@/features/bin-designer/hooks/useDesignerKeyboard';
import type { InteractionMode } from './useCutoutInteraction';
import { useCutoutKeyboardShortcuts } from './useCutoutKeyboardShortcuts';

const view = {
  onCameraPreset: vi.fn(),
  onResetView: vi.fn(),
  onToggleWireframe: vi.fn(),
  onToggleXray: vi.fn(),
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
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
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
