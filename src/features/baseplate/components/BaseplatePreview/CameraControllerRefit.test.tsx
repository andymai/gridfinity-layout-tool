import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import { CameraController } from './CameraController';

const scene = vi.hoisted(() => ({ camera: {}, width: 600 }));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: scene.camera,
    invalidate: () => {},
    size: { width: scene.width, height: 600 },
    get: () => ({ camera: scene.camera }),
  }),
}));

const reframe = vi.fn();
let camera = new PerspectiveCamera(45);
const target = new Vector3();

interface Shown {
  readonly wide: number;
  readonly deep?: number;
  /** Of a stack: its height, from one copy to the next, and how many there are. */
  readonly height?: number;
  readonly stride?: number;
  readonly copies?: string;
  /** How far padding on one side puts the middle of the plate off that of its grid. */
  readonly aside?: number;
  readonly cutOpen?: boolean;
}

/** What asks for a distance as large as its own size, in a square window. */
function plate(
  { wide, deep = wide, height = 4, stride = 0, copies = '', aside = 0, cutOpen = false }: Shown,
  orbit: object = { object: camera, target, update: () => {} }
) {
  const controls = orbit as OrbitControlsType;
  return (
    <CameraController
      controlsRef={{ current: controls }}
      invalidateRef={{ current: null }}
      whole={(aspect) => ({
        center: [aside, 0, height / 2],
        distance: Math.max(wide / aspect, deep, stride * 2),
      })}
      plateSize={[wide, deep].join()}
      copies={copies}
      strideMm={stride}
      topCutMm={null}
      cutOpen={cutOpen}
      reframe={reframe}
    />
  );
}

const look = (at: CameraDirection, distance: number) => {
  target.set(...at);
  camera.position.set(at[0], at[1], at[2] + distance);
};

beforeEach(() => {
  camera = new PerspectiveCamera(45);
  scene.camera = camera;
  scene.width = 600;
  reframe.mockClear();
});

it('starts on the whole plate', () => {
  render(plate({ wide: 500 }));
  expect(target.toArray()).toEqual([0, 0, 2]);
  expect(camera.position.distanceTo(target)).toBeCloseTo(500);
  expect(reframe).not.toHaveBeenCalled();
});

it('looks straight at the middle once the controls of its own camera are there', () => {
  const own = new Vector3();
  const { rerender } = render(plate({ wide: 500 }, { object: {}, target, update: () => {} }));
  camera = new PerspectiveCamera(45);
  scene.camera = camera;
  rerender(plate({ wide: 500, aside: 20 }, { object: camera, target: own, update: () => {} }));
  expect(own.toArray()).toEqual([20, 0, 2]);
  expect(camera.position.x).toBeCloseTo(20);
  expect(reframe).not.toHaveBeenCalled();
});

describe('padding on another side', () => {
  it('goes along with the middle of the plate and keeps the angle', () => {
    const { rerender } = render(plate({ wide: 500, aside: 50 }));
    camera.position.set(60, -300, 400);
    const eye = camera.position.clone().sub(target);
    rerender(plate({ wide: 500, aside: -50 }));
    expect(target.toArray()).toEqual([-50, 0, 2]);
    expect(camera.position.clone().sub(target).distanceTo(eye)).toBeCloseTo(0);
    expect(reframe).not.toHaveBeenCalled();
  });

  it('stays at an open cut, which keeps its place on the grid', () => {
    const { rerender } = render(plate({ wide: 500, aside: 50, cutOpen: true }));
    rerender(plate({ wide: 500, aside: -50, cutOpen: true }));
    expect(target.toArray()).toEqual([50, 0, 2]);
  });

  it('leaves a close-up at its place on the grid', () => {
    const { rerender } = render(plate({ wide: 500, aside: 50 }));
    look([10, 20, 2], 100);
    rerender(plate({ wide: 500, aside: -50 }));
    expect(target.toArray()).toEqual([10, 20, 2]);
  });
});

describe('another size', () => {
  it('shows the plate whole again, also from a close-up, when the change shows', () => {
    const { rerender } = render(plate({ wide: 500 }));
    rerender(plate({ wide: 530 }));
    expect(reframe).not.toHaveBeenCalled();
    look([80, 0, 2], 100);
    rerender(plate({ wide: 1000 }));
    expect(reframe).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('adds up small steps', () => {
    const { rerender } = render(plate({ wide: 500 }));
    look([80, 0, 2], 100);
    for (const wide of [540, 580, 620]) rerender(plate({ wide }));
    expect(reframe).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('counts what it does in this window', () => {
    scene.width = 300;
    const { rerender } = render(plate({ wide: 400, deep: 600 }));
    look([80, 0, 2], 100);
    rerender(plate({ wide: 500, deep: 600 }));
    expect(reframe).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('leaves a close-up alone that needs no more room in this window', () => {
    scene.width = 900;
    const { rerender } = render(plate({ wide: 400 }));
    look([80, 0, 2], 100);
    rerender(plate({ wide: 500, deep: 400 }));
    expect(reframe).not.toHaveBeenCalled();
  });

  it('is not blamed for what the window did', () => {
    const { rerender } = render(plate({ wide: 500 }));
    look([80, 0, 2], 100);
    scene.width = 550;
    rerender(plate({ wide: 500 }));
    rerender(plate({ wide: 506 }));
    expect(reframe).not.toHaveBeenCalled();
  });
});

describe('another window', () => {
  it('frames a whole plate again, also when it is panned', () => {
    const { rerender } = render(plate({ wide: 500 }));
    look([5, 0, 2], 500);
    scene.width = 300;
    rerender(plate({ wide: 500 }));
    expect(reframe).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('frames a plate again that is zoomed in a little, for that is no close-up', () => {
    const { rerender } = render(plate({ wide: 500 }));
    look([0, 0, 2], 440);
    scene.width = 300;
    rerender(plate({ wide: 500 }));
    expect(reframe).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('frames the plate again when it gets narrower bit by bit', () => {
    const { rerender } = render(plate({ wide: 500 }));
    for (const width of [570, 545]) {
      scene.width = width;
      rerender(plate({ wide: 500 }));
    }
    expect(reframe).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each<[string, CameraDirection]>([
    ['a corner', [80, 0, 2]],
    ['the middle', [0, 0, 2]],
  ])('leaves a close-up of %s alone', (_name, at) => {
    const { rerender } = render(plate({ wide: 500 }));
    look(at, 100);
    scene.width = 300;
    rerender(plate({ wide: 500 }));
    expect(reframe).not.toHaveBeenCalled();
  });
});

describe('a stack', () => {
  const stack = (stride: number, copies = 5) =>
    plate({ wide: 500, height: (copies - 1) * stride + 5, stride, copies: String(copies) });

  it('keeps a close-up on its copy, from the same angle, while it moves apart', () => {
    const { rerender } = render(stack(5));
    look([0, 0, 12.5], 100);
    rerender(stack(300));
    expect(target.toArray()).toEqual([0, 0, 602.5]);
    expect(camera.position.toArray()).toEqual([0, 0, 702.5]);
    expect(reframe).not.toHaveBeenCalled();
  });

  it('fits a view of the whole stack while it moves apart', () => {
    const { rerender } = render(stack(5));
    rerender(stack(300));
    expect(target.toArray()).toEqual([0, 0, 602.5]);
    expect(reframe).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('is shown whole when its number of copies changes, also from a close-up', () => {
    const { rerender } = render(stack(5));
    look([0, 0, 22.5], 100);
    rerender(stack(5, 2));
    expect(reframe).toHaveBeenCalledExactlyOnceWith(true);
  });
});
