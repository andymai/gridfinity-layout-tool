// @vitest-environment jsdom
import { PerspectiveCamera, TOUCH } from 'three';
import { OrbitControls } from 'three-stdlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const errors: unknown[] = [];

function keepError(event: ErrorEvent): void {
  event.preventDefault();
  errors.push(event.error);
}

function pointer(type: string, pointerType: 'mouse' | 'touch', pointerId: number, x: number) {
  return new PointerEvent(type, { pointerId, pointerType, clientX: x, clientY: 20, bubbles: true });
}

describe('a finger on the canvas while a mouse button is down', () => {
  beforeEach(() => {
    errors.length = 0;
    window.addEventListener('error', keepError);
  });

  afterEach(() => {
    window.removeEventListener('error', keepError);
  });

  // The controls keep no position for a mouse, so the second pointer of the gesture has none.
  it.each([
    ['rotate', { TWO: TOUCH.DOLLY_ROTATE, enableZoom: false }],
    ['pan', { TWO: TOUCH.DOLLY_PAN, enableZoom: false }],
    ['dolly', { TWO: TOUCH.DOLLY_PAN, enablePan: false }],
  ])('does not throw on a %s move', (_gesture, { TWO, ...settings }) => {
    const element = document.createElement('div');
    const camera = new PerspectiveCamera(50, 1, 0.1, 2000);
    camera.position.set(0, 0, 300);
    const controls = new OrbitControls(camera, element);
    Object.assign(controls, settings);
    controls.touches.TWO = TWO;
    let gestures = 0;
    controls.addEventListener('start', () => (gestures += 1));

    element.dispatchEvent(pointer('pointerdown', 'mouse', 1, 10));
    element.dispatchEvent(pointer('pointerdown', 'touch', 2, 30));
    const before = camera.position.clone();
    document.dispatchEvent(pointer('pointermove', 'touch', 2, 40));
    controls.dispose();

    expect(gestures).toBe(2);
    expect(errors).toEqual([]);
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-9);
  });
});
