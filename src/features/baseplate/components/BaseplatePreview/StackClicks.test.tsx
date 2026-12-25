import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  EventDispatcher,
  Group,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Scene,
} from 'three';
import type * as EditorEvents from '@/shared/analytics/posthog/editorEvents';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { StackClicks } from './StackClicks';

const canvasEl = document.createElement('canvas');
canvasEl.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
const camera = new PerspectiveCamera(50, 800 / 600, 0.1, 2000);
camera.position.set(0, 0, 400);
camera.updateMatrixWorld(true);
const scene = {
  ...{ camera, gl: { domElement: canvasEl }, raycaster: new Raycaster(), scene: new Scene() },
  controls: new EventDispatcher<{ change: object }>(),
};
vi.mock('@react-three/fiber', () => ({ useThree: () => scene }));
vi.mock('@/shared/analytics/posthog/editorEvents', async (original) => ({
  ...(await original<typeof EditorEvents>()),
  trackViewToolUsed: vi.fn(),
}));

const model = new Group();
model.add(new Mesh(new BoxGeometry(100, 100, 20)));
const modelRef = { current: model };
const onStack = vi.fn();
const show = (cut: CutPlaneEquation | null = null) =>
  render(<StackClicks {...{ modelRef, cut, onStack }} viewCube={false} />);

function click(clientX: number, clientY: number): void {
  for (const [type, el] of [
    ['pointerdown', canvasEl],
    ['pointerup', window],
  ] as const) {
    const event = new MouseEvent(type, { clientX, clientY, bubbles: true });
    Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: 'mouse' });
    act(() => void el.dispatchEvent(event));
  }
}

beforeEach(() => {
  onStack.mockClear();
  vi.mocked(trackViewToolUsed).mockClear();
});

it('says where a click landed on the stack, and nothing beside it', () => {
  show();
  click(10, 10);
  expect(onStack).not.toHaveBeenCalled();
  click(400, 300);
  expect(onStack).toHaveBeenCalledExactlyOnceWith(400, 300);
  expect(trackViewToolUsed).toHaveBeenCalledExactlyOnceWith('baseplate', 'pick_hint');
});

it('leaves out what a cut took away', () => {
  show({ normal: { x: -1, y: 0, z: 0 }, constant: -10 });
  click(400, 300);
  expect(onStack).not.toHaveBeenCalled();
  click(370, 300);
  expect(onStack).toHaveBeenCalledOnce();
});
