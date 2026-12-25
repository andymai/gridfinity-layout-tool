import { act, render } from '@testing-library/react';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scoop, SnowCover } from './snowCover';
import type { Snowballs } from './snowballs';
import { useSnowball } from './useSnowball';

const fiber = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock('@react-three/fiber', () => ({ useThree: () => fiber.state }));

const balls = { pickUp: vi.fn(), carry: vi.fn(), letGo: vi.fn() };
const cover = { scoop: vi.fn<() => Scoop | null>() };
const scoop = (distance: number): Scoop => ({ at: new Vector3(0, 0, 5), distance, scale: 1 });
const modelRef = { current: new Group() };

function Probe({ enabled = true }: { readonly enabled?: boolean }) {
  useSnowball({
    balls: balls as unknown as Snowballs,
    cover: cover as unknown as SnowCover,
    modelRef,
    enabled,
    viewCube: true,
  });
  return null;
}

const HELD = { buttons: 1 };

describe('useSnowball', () => {
  let canvas: HTMLCanvasElement;
  let orbit: { enabled: boolean };
  beforeEach(() => {
    vi.useFakeTimers();
    canvas = document.body.appendChild(document.createElement('canvas'));
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
    const camera = new PerspectiveCamera(45, 800 / 600);
    camera.up.set(0, 0, 1);
    camera.position.set(0, -100, 100);
    camera.lookAt(0, 0, 5);
    camera.updateMatrixWorld(true);
    orbit = { enabled: true };
    fiber.state = {
      camera,
      gl: { domElement: canvas },
      raycaster: new Raycaster(),
      controls: orbit,
      invalidate: vi.fn(),
    };
    const box = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
    modelRef.current = new Group().add(box);
    cover.scoop.mockReturnValue(scoop(50));
  });
  afterEach(() => {
    canvas.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  const send = (type: string, x: number, y: number, more: PointerEventInit = {}): void => {
    const init = { clientX: x, clientY: y, pointerId: 1, isPrimary: true, bubbles: true };
    act(() => void canvas.dispatchEvent(new PointerEvent(type, { ...init, ...more })));
  };

  it('throws the snow that a drag starts on, and gives the view back', () => {
    render(<Probe />);
    send('pointerdown', 400, 300);
    expect(orbit.enabled).toBe(false);
    for (let x = 410; x <= 450; x += 10) {
      vi.advanceTimersByTime(16);
      send('pointermove', x, 300, HELD);
    }
    expect(balls.pickUp).toHaveBeenCalledOnce();
    expect(balls.carry).toHaveBeenCalledTimes(5);
    expect(canvas.style.cursor).toBe('grabbing');
    send('pointerup', 450, 300);
    const [speed] = balls.letGo.mock.calls[0] as [Vector3];
    expect(speed.x).toBeGreaterThan(50);
    expect(orbit.enabled).toBe(true);
    expect(canvas.style.cursor).toBe('');
  });

  it('throws on a flick that is over after one move', () => {
    render(<Probe />);
    send('pointerdown', 400, 300);
    vi.advanceTimersByTime(16);
    send('pointermove', 450, 300, HELD);
    send('pointerup', 450, 300);
    const [speed] = balls.letGo.mock.calls[0] as [Vector3];
    expect(speed.x).toBeGreaterThan(50);
  });

  it('drops the ball where the pointer stood still', () => {
    render(<Probe />);
    send('pointerdown', 400, 300);
    send('pointermove', 410, 300, HELD);
    vi.advanceTimersByTime(16);
    send('pointermove', 450, 300, HELD);
    vi.advanceTimersByTime(300);
    send('pointerup', 450, 300);
    expect(balls.letGo).toHaveBeenCalledWith(new Vector3());
  });

  it('lets go when the button came up outside the page', () => {
    render(<Probe />);
    send('pointerdown', 400, 300);
    send('pointermove', 450, 300, HELD);
    send('pointermove', 500, 300);
    expect(balls.letGo).toHaveBeenCalledOnce();
    expect(orbit.enabled).toBe(true);
  });

  it('takes no snow for a click', () => {
    render(<Probe />);
    send('pointerdown', 400, 300);
    send('pointermove', 402, 300, HELD);
    send('pointerup', 402, 300);
    expect(balls.pickUp).not.toHaveBeenCalled();
    expect(balls.letGo).not.toHaveBeenCalled();
    expect(orbit.enabled).toBe(true);
  });

  it.each<[string, () => void, PointerEventInit]>([
    ['without snow under it', () => cover.scoop.mockReturnValue(null), {}],
    ['with a wall in front of the snow', () => cover.scoop.mockReturnValue(scoop(500)), {}],
    ['with a finger', () => undefined, { pointerType: 'touch' }],
    ['with the right button', () => undefined, { button: 2 }],
    ['that measures', () => undefined, { shiftKey: true }],
    ['that moves the view sideways', () => undefined, { ctrlKey: true }],
    ['on the cube', () => undefined, { clientX: 740, clientY: 512 }],
  ])('leaves a drag %s to the view', (_, setup, more) => {
    setup();
    render(<Probe />);
    send('pointerdown', 400, 300, more);
    expect(orbit.enabled).toBe(true);
    send('pointermove', 450, 300, { ...HELD, ...more });
    expect(balls.pickUp).not.toHaveBeenCalled();
  });

  it('gives the view back when it is turned off during a drag', () => {
    const { rerender } = render(<Probe />);
    send('pointerdown', 400, 300);
    send('pointermove', 450, 300, HELD);
    rerender(<Probe enabled={false} />);
    expect(orbit.enabled).toBe(true);
    expect(balls.letGo).toHaveBeenCalledOnce();
    send('pointerdown', 400, 300);
    expect(orbit.enabled).toBe(true);
  });

  it('shows that the snow can be taken', () => {
    render(<Probe />);
    send('pointermove', 400, 300);
    act(() => void vi.advanceTimersByTime(20));
    expect(canvas.style.cursor).toBe('grab');
    cover.scoop.mockReturnValue(null);
    send('pointermove', 20, 20);
    act(() => void vi.advanceTimersByTime(20));
    expect(canvas.style.cursor).toBe('');
  });
});
