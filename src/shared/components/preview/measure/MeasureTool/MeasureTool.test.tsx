import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render, act } from '@testing-library/react';
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from 'three';
import { linkCreaseEdges } from '@/shared/components/preview/creaseEdges';
import { createMeasureStore, useMeasureControl } from '../measureStore';
import { MeasureTool } from './MeasureTool';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const canvasEl = document.createElement('canvas');
canvasEl.getBoundingClientRect = () =>
  ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 }) as DOMRect;
const invalidate = vi.fn();

/**
 * A real camera and a real raycaster, not stubs. The tool converts screen
 * pixels to world millimetres through `Vector3.project`, so a fake camera does
 * not exercise the arithmetic the snap tolerance depends on; only R3F's React
 * glue is mocked here, which is the part that needs a WebGL context.
 */
const camera = new PerspectiveCamera(50, 800 / 600, 0.1, 1000);
camera.position.set(0, 0, 60);
camera.up.set(0, 1, 0);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
camera.updateProjectionMatrix();
const controls = { enabled: true };

vi.mock('@react-three/fiber', () => ({
  useFrame: () => {},
  useThree: () => ({
    camera,
    gl: { domElement: canvasEl },
    size: { width: 800, height: 600 },
    invalidate,
    controls,
    raycaster: new Raycaster(),
  }),
}));

vi.mock('@react-three/drei', () => ({
  Line: ({ points }: { points: unknown }) => (
    <div data-testid="measure-line" data-points={JSON.stringify(points)} />
  ),
  Text: ({ children }: { children: ReactNode }) => <div data-testid="measure-text">{children}</div>,
}));

/** A 20mm cube spanning z 0..20, centred on the origin in XY. */
function cubeMesh() {
  const v = [
    [-10, -10, 0],
    [10, -10, 0],
    [10, 10, 0],
    [-10, 10, 0],
    [-10, -10, 20],
    [10, -10, 20],
    [10, 10, 20],
    [-10, 10, 20],
  ];
  const faces = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [3, 7, 6],
    [3, 6, 2],
    [0, 4, 7],
    [0, 7, 3],
    [1, 2, 6],
    [1, 6, 5],
  ];
  const out: number[] = [];
  for (const f of faces) for (const i of f) out.push(...v[i]);
  return new BufferGeometry().setAttribute(
    'position',
    new BufferAttribute(new Float32Array(out), 3)
  );
}

const model = new Group();
const modelRef = { current: model };

function seedMesh(creases: readonly number[] = []): void {
  const geometry = cubeMesh();
  linkCreaseEdges(
    geometry,
    new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(creases), 3))
  );
  model.add(new Mesh(geometry));
}

function pointer(type: string, x: number, y: number, init: PointerEventInit = {}): void {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...init });
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
  Object.defineProperty(event, 'isPrimary', { value: init.isPrimary ?? true });
  Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'mouse' });
  act(() => {
    if (type === 'pointerup') window.dispatchEvent(event);
    else canvasEl.dispatchEvent(event);
  });
}

const POINT = { x: 0, y: 0, z: 0, kind: 'surface' } as const;
let store = createMeasureStore();
const measure = () => store.actions.now();

function Tool(props: Omit<ComponentProps<typeof MeasureTool>, 'measure' | 'highlight'>) {
  return <MeasureTool highlight="#3b82f6" measure={useMeasureControl(store)} {...props} />;
}

describe('MeasureTool', () => {
  beforeEach(() => {
    store = createMeasureStore();
    model.clear();
    invalidate.mockClear();
    controls.enabled = true;
  });

  it('draws nothing at rest, so an idle tool costs the scene nothing', () => {
    const { container } = render(<Tool modelRef={modelRef} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('places a point on a click that did not travel', () => {
    seedMesh();
    store.actions.setActive(true);
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300);
    pointer('pointerup', 400, 300);

    expect(measure().points).toHaveLength(1);
  });

  it('leaves a click on the view cube to the cube, also with the model behind it', () => {
    seedMesh();
    store.actions.setActive(true);
    // So small that the cube is in the middle, in front of the model.
    const canvas = vi
      .spyOn(canvasEl, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(340, 212, 120, 176));
    const { rerender } = render(<Tool modelRef={modelRef} viewCube />);
    pointer('pointerdown', 400, 300);
    pointer('pointerup', 400, 300);
    expect(measure().points).toHaveLength(0);
    rerender(<Tool modelRef={modelRef} />);
    pointer('pointerdown', 400, 300);
    pointer('pointerup', 400, 300);
    expect(measure().points).toHaveLength(1);
    canvas.mockRestore();
  });

  it('labels a distance once there is one', () => {
    store.actions.setActive(true);
    const { queryAllByTestId } = render(<Tool modelRef={modelRef} />);
    act(() => store.actions.setPoints([POINT, POINT]));
    expect(queryAllByTestId('measure-text')).toHaveLength(0);
    act(() => store.actions.setPoints([POINT, { ...POINT, x: 12 }]));
    expect(queryAllByTestId('measure-text')).toHaveLength(2);
  });

  it('treats a travelled pointer as an orbit, not a pick', () => {
    // Told apart by distance rather than duration: a slow, deliberate tap is
    // still a pick, and a fast flick is still an orbit.
    seedMesh();
    store.actions.setActive(true);
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300);
    pointer('pointermove', 460, 340);
    pointer('pointerup', 460, 340);

    expect(measure().points).toHaveLength(0);
  });

  it('takes a tap whose finger rolled a little', () => {
    seedMesh();
    store.actions.setActive(true);
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { pointerType: 'touch' });
    pointer('pointermove', 406, 304, { pointerType: 'touch' });
    pointer('pointerup', 406, 304, { pointerType: 'touch' });

    expect(measure().points).toHaveLength(1);
  });

  it('takes no pick from a pinch, whichever finger is the last to lift', () => {
    seedMesh();
    store.actions.setActive(true);
    render(<Tool modelRef={modelRef} />);
    const first = { pointerType: 'touch' };
    const second = { pointerType: 'touch', pointerId: 2, isPrimary: false };

    pointer('pointerdown', 400, 300, first);
    pointer('pointerdown', 402, 302, second);
    pointer('pointerup', 402, 302, second);
    pointer('pointerup', 400, 300, first);
    pointer('pointerdown', 400, 300, first);
    pointer('pointerdown', 402, 302, second);
    pointer('pointerup', 400, 300, first);
    pointer('pointerup', 402, 302, second);

    expect(measure().points).toHaveLength(0);
  });

  it('ignores picks entirely while the tool is off', () => {
    seedMesh();
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300);
    pointer('pointerup', 400, 300);

    expect(measure().points).toHaveLength(0);
  });

  it('starts a fresh measurement on the third pick', () => {
    seedMesh();
    store.actions.setActive(true);
    render(<Tool modelRef={modelRef} />);

    for (let i = 0; i < 3; i++) {
      pointer('pointerdown', 400, 300);
      pointer('pointerup', 400, 300);
    }

    expect(measure().points).toHaveLength(1);
  });

  it('measures on shift+drag even with the tool off, and restores orbit after', () => {
    seedMesh();
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { shiftKey: true });
    expect(measure().points).toHaveLength(1);

    pointer('pointermove', 460, 340, { shiftKey: true });
    expect(measure().points).toHaveLength(2);

    pointer('pointerup', 460, 340, { shiftKey: true });
    expect(measure().active).toBe(false);
  });

  it('measures between two points on shift+drag when thickness came last', () => {
    seedMesh();
    store.actions.setMode('thickness');
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { shiftKey: true });
    pointer('pointermove', 460, 340, { shiftKey: true });

    expect(measure().mode).toBe('points');
    expect(measure().points).toHaveLength(2);
  });

  it('starts where a shift+drag from beside the model first meets it', () => {
    seedMesh();
    store.actions.setMode('thickness');
    const old = { x: 90, y: 90, z: 90, kind: 'surface' } as const;
    store.actions.setPoints([old, old]);
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 5, 5, { shiftKey: true });
    pointer('pointermove', 8, 8, { shiftKey: true });
    expect(measure().points).toEqual([old, old]);

    pointer('pointermove', 400, 300, { shiftKey: true });
    expect(measure().mode).toBe('points');
    expect(measure().points).toHaveLength(1);

    pointer('pointermove', 460, 340, { shiftKey: true });
    expect(measure().points).toHaveLength(2);
    expect(measure().points).not.toContainEqual(old);
  });

  it('stays cleared when Escape ends a shift+drag that goes on', () => {
    seedMesh();
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { shiftKey: true });
    pointer('pointermove', 430, 320, { shiftKey: true });
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    pointer('pointermove', 460, 340, { shiftKey: true });
    expect(measure().points).toHaveLength(0);
  });

  it('hands orbit back if it unmounts mid-scrub', () => {
    // Otherwise the camera is frozen for good, with nothing on screen naming
    // the measuring tool as the reason.
    seedMesh();
    const { unmount } = render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { shiftKey: true });
    expect(controls.enabled).toBe(false);

    unmount();
    expect(controls.enabled).toBe(true);
  });

  it('keeps orbit suspended for the whole scrub, not just the first frame', () => {
    seedMesh();
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { shiftKey: true });
    pointer('pointermove', 430, 320, { shiftKey: true });

    expect(controls.enabled).toBe(false);
  });

  it('drops the measurement when the tool is switched off', () => {
    // The banner is the only Clear control, so a measurement outliving it could
    // not be dismissed without reopening the tool.
    seedMesh();
    store.actions.setActive(true);
    render(<Tool modelRef={modelRef} />);
    pointer('pointerdown', 400, 300);
    pointer('pointerup', 400, 300);
    expect(measure().points).toHaveLength(1);

    store.actions.setActive(false);

    expect(measure().points).toHaveLength(0);
  });

  it('keeps a shift+drag measurement, which never had a banner to lose', () => {
    // The deliberate exception to the rule above: taken with the tool off, so
    // there is no chrome to disappear and Escape is the dismiss.
    seedMesh();
    const { container } = render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300, { shiftKey: true });
    pointer('pointermove', 430, 320, { shiftKey: true });
    pointer('pointerup', 430, 320, { shiftKey: true });

    expect(measure().active).toBe(false);
    expect(measure().points).toHaveLength(2);
    expect(container).not.toBeEmptyDOMElement();
  });

  it('clears a tool-less measurement on Escape', () => {
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    seedMesh();
    render(<Tool modelRef={modelRef} />);
    pointer('pointerdown', 400, 300, { shiftKey: true });
    expect(measure().points).toHaveLength(1);

    act(() => {
      document.dispatchEvent(escape);
    });

    expect(measure().points).toHaveLength(0);
    expect(escape.defaultPrevented).toBe(true);
  });

  it('measures thickness from the clicked face, not from a crease edge behind it', () => {
    // A crease 0.5mm under the top face, inside the snap reach: on a 1.2mm
    // wall, the inner face's edges sit this close to a click on the outer face.
    seedMesh([-5, 0, 19.5, 5, 0, 19.5]);
    store.actions.setActive(true);
    store.actions.setMode('thickness');
    render(<Tool modelRef={modelRef} />);

    pointer('pointerdown', 400, 300);
    pointer('pointerup', 400, 300);

    const [from, to] = measure().points;
    expect(from.z).toBeCloseTo(20);
    expect(to.z).toBeCloseTo(0);
  });

  describe('on a cut', () => {
    /** Takes away everything above z 5, on the side of the camera. */
    const cut = { normal: { x: 0, y: 0, z: -1 }, constant: 5 };

    it('places the point on the cut, not on the surface it removed', () => {
      seedMesh();
      store.actions.setActive(true);
      render(<Tool modelRef={modelRef} cut={cut} />);

      pointer('pointerdown', 400, 300);
      pointer('pointerup', 400, 300);

      expect(measure().points[0].z).toBeCloseTo(5);
    });

    it('snaps to the outline of the cut', () => {
      seedMesh();
      store.actions.setActive(true);
      render(<Tool modelRef={modelRef} cut={cut} />);

      const edge = new Vector3(9.9, 0, 5).project(camera);
      const x = ((edge.x + 1) / 2) * 800;
      pointer('pointerdown', x, 300);
      pointer('pointerup', x, 300);

      expect(measure().points[0]).toMatchObject({ kind: 'edge' });
      expect(measure().points[0].x).toBeCloseTo(10);
    });

    it('measures thickness across the cut face', () => {
      seedMesh();
      store.actions.setActive(true);
      store.actions.setMode('thickness');
      render(<Tool modelRef={modelRef} cut={cut} />);

      const inside = new Vector3(8, 1, 5).project(camera);
      const x = ((inside.x + 1) / 2) * 800;
      const y = ((1 - inside.y) / 2) * 600;
      pointer('pointerdown', x, y);
      pointer('pointerup', x, y);

      const [from, to] = measure().points;
      expect(from.x).toBeCloseTo(10);
      expect(to.x).toBeCloseTo(-10);
      expect([from.z, to.z]).toEqual([5, 5]);
    });
  });

  it('leaves an Escape that takes back what is typed in a field', () => {
    seedMesh();
    const { container } = render(
      <>
        <input />
        <Tool modelRef={modelRef} />
      </>
    );
    pointer('pointerdown', 400, 300, { shiftKey: true });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    act(() => void container.querySelector('input')?.dispatchEvent(escape));
    expect(measure().points).toHaveLength(1);
  });

  it('leaves an Escape that something else already used', () => {
    seedMesh();
    render(<Tool modelRef={modelRef} />);
    pointer('pointerdown', 400, 300, { shiftKey: true });
    const used = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    used.preventDefault();
    act(() => void document.dispatchEvent(used));
    expect(measure().points).toHaveLength(1);
  });
});
