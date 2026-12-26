import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { OrthographicCamera } from 'three';
import { useDesignerKeyboard } from '@/features/bin-designer/hooks/useDesignerKeyboard';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { _resetWorkshopClipboard } from '@/features/bin-designer/store/slices/paramSlice/assemblyActions';
import { findAssemblyPart } from '@/features/bin-designer/utils/assemblyTree';
import type {
  AssemblyPartNode,
  AssemblyPartType,
  AssemblyStructure,
} from '@/shared/types/assembly';
import { useWorkshopInteraction } from './useWorkshopInteraction';
import { PartInspector } from './WorkshopPanel/PartInspector';

const invalidate = vi.fn();
// Stands in front of the base and looks along +y, so "up" is +y and "right" +x.
const camera = new OrthographicCamera();
camera.position.set(0, -100, 100);
vi.mock('@react-three/fiber', () => ({
  useThree: (selector: (s: unknown) => unknown) => {
    const state = { camera, controls: null, invalidate, get: () => state };
    return selector(state);
  },
}));

const EXTENT = { w: 84, d: 84 };
const store = () => useDesignerStore.getState();

function assembly(): AssemblyStructure {
  const { structure } = store();
  if (structure?.kind !== 'assembly') throw new Error('expected an assembly');
  return structure;
}

function part(id: string): AssemblyPartNode {
  const node = findAssemblyPart(assembly().parts, id);
  if (!node) throw new Error(`no part ${id}`);
  return node;
}

function addPart(type: AssemblyPartType, x = 20, y = 30): string {
  const id = store().addAssemblyPart(type, null, { x, y });
  if (!id) throw new Error('the part was refused');
  return id;
}

const at = (id: string) => ({ x: part(id).transform.x, y: part(id).transform.y });
const undoSteps = () => store().history.past.length;
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key, ...init });

function renderWorkshop() {
  return renderHook(() => {
    const structure = useDesignerStore((s) => s.structure);
    if (structure?.kind !== 'assembly') throw new Error('expected an assembly');
    return useWorkshopInteraction(structure, EXTENT);
  }).result;
}

function Inspector({ id }: { id: string }): ReactElement {
  useDesignerStore((s) => s.structure);
  return createElement(PartInspector, { node: part(id) });
}

beforeEach(() => {
  useDesignerStore.setState(useDesignerStore.getInitialState());
  _resetWorkshopClipboard();
  store().newDesign('assembly');
});

describe('keys from the canvas', () => {
  it.each([
    ['ArrowRight', {}, { x: 23.5, y: 30 }],
    ['ArrowLeft', {}, { x: 16.5, y: 30 }],
    ['ArrowUp', {}, { x: 20, y: 33.5 }],
    ['ArrowDown', {}, { x: 20, y: 26.5 }],
    ['ArrowRight', { altKey: true }, { x: 20.1, y: 30 }],
  ])('nudges the part by one snap step on %s %o', (key, init, expected) => {
    const id = addPart('post');
    renderWorkshop();
    const before = undoSteps();
    press(key, init);
    expect(at(id).x).toBeCloseTo(expected.x);
    expect(at(id).y).toBeCloseTo(expected.y);
    expect(undoSteps()).toBe(before + 1);
  });

  it.each(['Delete', 'Backspace'])('removes the selection on %s', (key) => {
    addPart('post');
    renderWorkshop();
    press(key);
    expect(assembly().parts).toEqual([]);
  });

  it('pastes beside the source, or under a pointer that rests on a surface', () => {
    addPart('post', 20, 30);
    const workshop = renderWorkshop();
    press('c', { ctrlKey: true });
    press('v', { ctrlKey: true });
    expect(assembly().parts[1].transform).toMatchObject({ x: 28, y: 38 });

    act(() => workshop.current.onSurfaceMove({ parentId: null, topZ: 0, x: 60, y: 10 }));
    press('v', { metaKey: true });
    expect(assembly().parts[2].transform).toMatchObject({ x: 60, y: 10 });
  });

  it('selects all, duplicates and clears the selection', () => {
    addPart('post');
    addPart('block', 50, 50);
    renderWorkshop();
    press('a', { ctrlKey: true });
    expect(store().ui.selectedAssemblyPartIds).toHaveLength(2);
    press('d', { ctrlKey: true });
    expect(assembly().parts).toHaveLength(4);
    press('Escape');
    expect(store().ui.selectedAssemblyPartIds).toEqual([]);
  });

  it('rotates the selection on R after the camera shortcuts have seen the key', () => {
    const id = addPart('post');
    const ignore = (): void => undefined;
    renderHook(() =>
      useDesignerKeyboard({
        onCameraPreset: ignore,
        onResetView: ignore,
        onToggleWireframe: ignore,
        onToggleXray: ignore,
        onToggleProjection: ignore,
        onUndo: ignore,
        onRedo: ignore,
      })
    );
    renderWorkshop();
    press('r');
    expect(part(id).transform.rotZDeg).toBe(90);
  });

  it('puts an armed part down before it clears the selection', () => {
    const id = addPart('post');
    renderWorkshop();
    act(() => store().setWorkshopPendingPartType('block'));
    press('Escape');
    expect(store().ui.workshopPendingPartType).toBeNull();
    expect(store().ui.selectedAssemblyPartIds).toEqual([id]);
  });
});

describe('keys from a control', () => {
  it('leaves the part in place when an arrow changes the groove style', () => {
    const id = addPart('cradle');
    renderWorkshop();
    render(createElement(Inspector, { id }));
    const before = { at: at(id), undoSteps: undoSteps() };
    press('ArrowRight', {}, screen.getByRole('radio', { checked: true }));
    expect(part(id).params).toMatchObject({ grooveStyle: 'vee' });
    expect(at(id)).toEqual(before.at);
    expect(undoSteps()).toBe(before.undoSteps + 1);
  });

  // These controls let the key through, so only the focus check keeps it from the part.
  it.each([
    ['Backspace', 'the X field'],
    ['Delete', 'the X field'],
    ['r', 'the X field'],
    ['ArrowRight', 'the X field'],
    ['Backspace', 'a picker'],
    ['Delete', 'a picker'],
    ['r', 'a picker'],
  ])('leaves the part alone on %s in %s', (key, control) => {
    const id = addPart('cradle');
    renderWorkshop();
    render(createElement(Inspector, { id }));
    const focused =
      control === 'a picker'
        ? screen.getByRole('radio', { checked: true })
        : screen.getByRole('spinbutton', { name: 'X' });
    const before = { parts: assembly().parts, undoSteps: undoSteps() };
    expect(press(key, {}, focused)).toBe(true);
    expect(assembly().parts).toEqual(before.parts);
    expect(undoSteps()).toBe(before.undoSteps);
  });

  // A click leaves the focus on these controls, and they have no use for the chords.
  describe.each([
    ['the groove picker', () => screen.getByRole('radio', { checked: true })],
    [
      'the Mirror switch',
      () => {
        fireEvent.click(screen.getByRole('button', { name: 'Repeat' }));
        return screen.getByRole('switch', { name: 'Mirror' });
      },
    ],
  ])('with the focus on %s', (_name, findControl) => {
    function focusControl(): { id: string; control: HTMLElement } {
      const id = addPart('cradle');
      renderWorkshop();
      render(createElement(Inspector, { id }));
      return { id, control: findControl() };
    }

    it('copies and pastes the selected part, not an older copy', () => {
      store().copyAssemblyParts([addPart('post', 60, 60)]);
      const { control } = focusControl();
      expect(press('c', { metaKey: true }, control)).toBe(false);
      expect(press('v', { metaKey: true }, control)).toBe(false);
      expect(assembly().parts.map((p) => p.type)).toEqual(['post', 'cradle', 'cradle']);
    });

    it('duplicates the selected part', () => {
      const { control } = focusControl();
      expect(press('d', { ctrlKey: true }, control)).toBe(false);
      expect(assembly().parts.map((p) => p.type)).toEqual(['cradle', 'cradle']);
    });

    it('selects all parts, not the text of the page', () => {
      const other = addPart('post', 60, 60);
      const { id, control } = focusControl();
      expect(press('a', { metaKey: true }, control)).toBe(false);
      expect(store().ui.selectedAssemblyPartIds).toEqual([other, id]);
    });
  });

  it.each(['a', 'c', 'v', 'd'])('leaves Ctrl+%s in the X field to the browser', (key) => {
    store().copyAssemblyParts([addPart('post', 60, 60)]);
    const id = addPart('cradle');
    renderWorkshop();
    render(createElement(Inspector, { id }));
    const { parts } = assembly();
    const field = screen.getByRole('spinbutton', { name: 'X' });
    expect(press(key, { ctrlKey: true }, field)).toBe(true);
    expect(assembly().parts).toEqual(parts);
    expect(store().ui.selectedAssemblyPartIds).toEqual([id]);
    store().pasteAssemblyParts();
    expect(assembly().parts.at(-1)?.type).toBe('post');
  });

  it('leaves the part in place when another control has used the arrow', () => {
    const id = addPart('post');
    renderWorkshop();
    const onKeyDown = (e: KeyboardEvent): void => e.preventDefault();
    render(createElement('button', { role: 'tab', onKeyDown }));
    const before = at(id);
    press('ArrowRight', {}, screen.getByRole('tab'));
    expect(at(id)).toEqual(before);
  });

  it('puts an armed part down on Escape, unless an open panel used the key', () => {
    renderWorkshop();
    const usedBy = { panel: true };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (usedBy.panel) e.preventDefault();
    };
    render(createElement('input', { onKeyDown }));
    act(() => store().setWorkshopPendingPartType('block'));
    press('Escape', {}, screen.getByRole('textbox'));
    expect(store().ui.workshopPendingPartType).toBe('block');

    usedBy.panel = false;
    press('Escape', {}, screen.getByRole('textbox'));
    expect(store().ui.workshopPendingPartType).toBeNull();
  });
});

describe('fine snap', () => {
  function hoverOffGrid() {
    const workshop = renderWorkshop();
    act(() => workshop.current.onSurfaceMove({ parentId: null, topZ: 0, x: 10.2, y: 0 }));
    return () => workshop.current.ghostPosition?.x;
  }

  it('is on while Alt is down, in a field too', () => {
    const ghostX = hoverOffGrid();
    render(createElement('input'));
    const field = screen.getByRole('textbox');
    expect(ghostX()).toBeCloseTo(10.5);
    press('Alt', {}, field);
    expect(ghostX()).toBeCloseTo(10.2);
    fireEvent.keyUp(field, { key: 'Alt' });
    expect(ghostX()).toBeCloseTo(10.5);
  });

  it('ends when the window loses focus, because Alt+Tab sends no keyup', () => {
    const ghostX = hoverOffGrid();
    press('Alt');
    expect(ghostX()).toBeCloseTo(10.2);
    fireEvent.blur(window);
    expect(ghostX()).toBeCloseTo(10.5);
  });
});
