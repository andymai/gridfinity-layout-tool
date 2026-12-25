import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  EventDispatcher,
  Group,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SphereGeometry,
} from 'three';
import { CUT_HANDLE } from '../cutView/cutHandle';
import { VIEW_CUBE_MARGIN } from '../ViewCube/viewCubePlace';
import { usePickPointer } from './usePickPointer';

const canvasEl = document.createElement('canvas');
canvasEl.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
const controls = new EventDispatcher<{ change: object }>();
const scene = {
  controls,
  camera: new PerspectiveCamera(50, 800 / 600, 0.1, 2000),
  gl: { domElement: canvasEl },
  raycaster: new Raycaster(),
  scene: new Scene(),
};
vi.mock('@react-three/fiber', () => ({ useThree: () => scene }));

type At = readonly [x: number, y: number];
const MIDDLE: At = [400, 300];

let hovered: string | null = null;
let selected: string | null = null;
const picks = {
  hover: (key: string | null) => void (hovered = key),
  selected: () => selected,
  select: (key: string | null) => void (selected = key),
};
const onPoint = vi.fn();
const ownsKey = vi.fn(() => false);
/** The left half of the canvas is one thing, and the right half another. */
const halves = ({ clientX }: PointerEvent): string | null => (clientX < 400 ? 'left' : 'right');

const show = (viewCube = false) =>
  renderHook(({ keyAt }) => usePickPointer({ keyAt, picks, viewCube, onPoint, ownsKey }), {
    initialProps: { keyAt: halves },
  });

function pointer(type: string, [x, y]: At, init: PointerEventInit = {}): void {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...init });
  const { isPrimary = true, pointerType = 'mouse' } = init;
  Object.assign(event, { pointerId: 1, isPrimary, pointerType });
  act(() => void (type === 'pointerup' ? window : canvasEl).dispatchEvent(event));
}
function click(at: At, init?: PointerEventInit): void {
  pointer('pointerdown', at, init);
  pointer('pointerup', at, init);
}
const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

beforeEach(() => {
  [hovered, selected] = [null, null];
  ownsKey.mockReturnValue(false);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0);
    return 0;
  });
});

it('hovers what is under the pointer, until it leaves or the view turns', () => {
  show();
  pointer('pointermove', MIDDLE);
  expect([hovered, canvasEl.style.cursor]).toEqual(['right', 'pointer']);
  expect(onPoint).toHaveBeenLastCalledWith(400, 300);
  pointer('pointerout', MIDDLE);
  expect([hovered, canvasEl.style.cursor]).toEqual([null, '']);
  pointer('pointermove', MIDDLE);
  act(() => controls.dispatchEvent({ type: 'change' }));
  expect(hovered).toBeNull();
});

it('leaves a list that the pointer goes to with what it hovers, also the same part', () => {
  render(
    <>
      <div data-testid="view" />
      <button type="button" onPointerEnter={() => picks.hover('right')}>
        Right
      </button>
    </>
  );
  screen.getByTestId('view').append(canvasEl);
  const { rerender } = show();
  pointer('pointermove', MIDDLE);
  const relatedTarget = screen.getByText('Right');
  fireEvent(canvasEl, new MouseEvent('pointerout', { bubbles: true, relatedTarget }));
  canvasEl.dispatchEvent(new MouseEvent('pointerleave', { relatedTarget }));
  expect(hovered).toBe('right');
  rerender({ keyAt: () => null });
  expect(hovered).toBe('right');
});

it('hovers nothing once there is another model', () => {
  const { rerender } = show();
  pointer('pointermove', MIDDLE);
  rerender({ keyAt: () => null });
  expect(hovered).toBeNull();
});

it('selects on a click, and lets go on a second one', () => {
  show();
  click(MIDDLE);
  expect(selected).toBe('right');
  click([100, 300]);
  expect(selected).toBe('left');
  click([100, 300]);
  expect(selected).toBeNull();
});

it('takes a tap that rolls a little, and not a drag or a pinch', () => {
  show();
  pointer('pointerdown', MIDDLE, { pointerType: 'touch' });
  pointer('pointermove', [408, 300], { pointerType: 'touch' });
  pointer('pointerup', [408, 300], { pointerType: 'touch' });
  expect(selected).toBe('right');
  selected = null;
  pointer('pointerdown', MIDDLE);
  pointer('pointermove', [420, 300], { buttons: 1 });
  pointer('pointerup', [420, 300]);
  pointer('pointerdown', MIDDLE);
  pointer('pointerdown', [500, 300], { isPrimary: false });
  pointer('pointerup', MIDDLE);
  expect(selected).toBeNull();
});

it('tells of a click that found nothing, and not of a drag or one on a control', () => {
  const missed = vi.fn();
  const keyAt = ({ clientX }: PointerEvent) => (clientX < 400 ? 'left' : null);
  renderHook(() => usePickPointer({ keyAt, picks: { ...picks, missed }, viewCube: true, onPoint }));
  click([100, 300]);
  expect(missed).not.toHaveBeenCalled();
  click(MIDDLE);
  expect(missed).toHaveBeenCalledOnce();
  expect(selected).toBeNull();
  pointer('pointerdown', MIDDLE);
  pointer('pointermove', [450, 340]);
  pointer('pointerup', [450, 340]);
  click([800 - VIEW_CUBE_MARGIN[0], 600 - VIEW_CUBE_MARGIN[1]]);
  expect(missed).toHaveBeenCalledOnce();
});

it('leaves other buttons, and Shift for measuring, alone', () => {
  show();
  click(MIDDLE, { button: 2 });
  click(MIDDLE, { shiftKey: true });
  expect(selected).toBeNull();
});

it('keeps the selection while a click on the view cube turns the view', () => {
  show(true);
  click(MIDDLE);
  const [fromRight, fromBottom] = VIEW_CUBE_MARGIN;
  click([800 - fromRight, 600 - fromBottom]);
  expect(selected).toBe('right');
});

it('leaves the handle of a cut alone, with the cursor that it sets', () => {
  const handle = new Group().add(Object.assign(new Mesh(new SphereGeometry(1)), CUT_HANDLE));
  handle.position.set(0, 0, -20);
  scene.scene.add(handle);
  scene.scene.updateMatrixWorld();
  show();
  click([100, 300]);
  pointer('pointermove', [100, 300]);
  canvasEl.style.cursor = 'grab';
  pointer('pointermove', MIDDLE);
  expect([hovered, canvasEl.style.cursor]).toEqual([null, 'grab']);
  click(MIDDLE);
  expect(selected).toBe('left');
  handle.visible = false;
  click(MIDDLE);
  expect(selected).toBe('right');
  scene.scene.clear();
});

it('lets go on Escape, unless something else needs the key', () => {
  show();
  click(MIDDLE);
  ownsKey.mockReturnValue(true);
  act(() => void escape());
  expect(selected).toBe('right');
  ownsKey.mockReturnValue(false);
  act(() => void escape());
  expect(selected).toBeNull();
});
