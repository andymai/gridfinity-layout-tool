import { OrthographicCamera, PerspectiveCamera, Spherical, Vector3 } from 'three';
import { distanceToOrthoZoom } from '@/shared/utils/cameraProjection';
import { turntableOffset } from '@/shared/utils/turntable';
import { describe, it, expect } from 'vitest';
import type { CutBox } from '@/shared/components/preview/cutView/cutPlacement';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import { FRAME_FILL } from '@/shared/utils/cameraPresets';

const {
  calculateIdealDistance,
  distanceToShowPlate,
  wholePlateFrame,
  calculateStackIdealDistance,
  calculateMaxOrbitDistance,
  calculateFarPlane,
  MAX_DISTANCE_FACTOR,
  MAX_DISTANCE_FLOOR,
  FAR_PLANE_FLOOR,
} = await import('./cameraUtils');

describe('cameraUtils', () => {
  describe('calculateIdealDistance', () => {
    it('returns a positive distance', () => {
      const distance = calculateIdealDistance(4, 4, 42, 0, 0, 0, 0, 45);
      expect(distance).toBeGreaterThan(0);
    });

    it('increases with larger dimensions', () => {
      const small = calculateIdealDistance(2, 2, 42, 0, 0, 0, 0, 45);
      const large = calculateIdealDistance(8, 8, 42, 0, 0, 0, 0, 45);
      expect(large).toBeGreaterThan(small);
    });

    it('frames the depth axis on the non-square Y pitch', () => {
      // A tall plate where depth dominates the framing: a larger Y pitch must
      // push the camera further out, not stay pinned to the square X pitch.
      const square = calculateIdealDistance(1, 10, 42, 0, 0, 0, 0, 45, 1);
      const nonSquare = calculateIdealDistance(1, 10, 42, 0, 0, 0, 0, 45, 1, 50);
      expect(nonSquare).toBeGreaterThan(square);
    });

    it('increases with padding', () => {
      const noPad = calculateIdealDistance(4, 4, 42, 0, 0, 0, 0, 45);
      const withPad = calculateIdealDistance(4, 4, 42, 10, 10, 10, 10, 45);
      expect(withPad).toBeGreaterThan(noPad);
    });

    it('pulls camera closer for a wide plate in a landscape viewport', () => {
      // For a width-dominant plate (outerW >> outerD), the width constraint
      // drives idealDistance. A landscape viewport (aspect > 1) can fit that
      // width with the camera sitting closer; the distance must be smaller than
      // in a square viewport where the full diagonal is the limiting factor.
      const square = calculateIdealDistance(8, 2, 42, 0, 0, 0, 0, 45, 1.0);
      const wide = calculateIdealDistance(8, 2, 42, 0, 0, 0, 0, 45, 1.5);
      expect(wide).toBeLessThan(square);
    });

    it('frames a wide plate without letterboxing in a landscape viewport', () => {
      // Regression: a 10×2 plate in a 1.5:1 viewport used to be framed by the
      // bounding-sphere diagonal, leaving the plate occupying only ~12% of
      // viewport height. With aspect-aware framing the width constraint drives
      // the distance and the plate fills FRAME_FILL of the narrower viewport axis.
      const fov = 45;
      const aspect = 1.5;
      const dist = calculateIdealDistance(10, 2, 42, 0, 0, 0, 0, fov, aspect);
      const halfFovTan = Math.tan((fov / 2) * (Math.PI / 180));
      const outerW = 10 * 42;
      const outerD = 2 * 42;
      const halfVisibleW = dist * halfFovTan * aspect;
      const halfVisibleH = dist * halfFovTan;
      // Both plate dimensions must fit inside the framed viewport.
      expect(outerW / 2).toBeLessThanOrEqual(halfVisibleW + 0.01);
      expect(outerD / 2).toBeLessThanOrEqual(halfVisibleH + 0.01);
      // Width drives the framing, so it fills exactly FRAME_FILL of the
      // visible width (within floating-point tolerance).
      expect(outerW / 2 / halfVisibleW).toBeCloseTo(FRAME_FILL, 5);
    });
  });

  describe('calculateStackIdealDistance', () => {
    it('returns a positive distance', () => {
      expect(calculateStackIdealDistance(200, 200, 50, 45)).toBeGreaterThan(0);
    });

    it('increases with taller stacks', () => {
      const short = calculateStackIdealDistance(200, 200, 20, 45);
      const tall = calculateStackIdealDistance(200, 200, 100, 45);
      expect(tall).toBeGreaterThan(short);
    });

    it('accounts for height so tall stacks fit in the view', () => {
      const heightMm = 100;
      const widthMm = 200;
      const depthMm = 200;
      const fov = 45;
      const dist = calculateStackIdealDistance(widthMm, depthMm, heightMm, fov);
      // Bounding sphere must fit inside the FOV at this distance.
      const boundingRadius = Math.sqrt(
        (widthMm / 2) ** 2 + (depthMm / 2) ** 2 + (heightMm / 2) ** 2
      );
      const halfFovRad = (fov / 2) * (Math.PI / 180);
      expect(dist * Math.sin(halfFovRad)).toBeCloseTo(boundingRadius / FRAME_FILL, 3);
    });
  });

  it('fits a stack in a window that is narrower than high', () => {
    const [aspect, radius] = [0.4, Math.hypot(200, 100, 50) / 2];
    const dist = calculateStackIdealDistance(200, 100, 50, 45, aspect);
    const halfWidth = Math.atan(Math.tan(Math.PI / 8) * aspect);
    expect(dist * Math.sin(halfWidth)).toBeCloseTo(radius / FRAME_FILL, 3);
    expect(calculateStackIdealDistance(200, 100, 50, 45, 2)).toBe(
      calculateStackIdealDistance(200, 100, 50, 45)
    );
  });

  describe('calculateMaxOrbitDistance', () => {
    it('respects the floor for tiny ideal distances', () => {
      expect(calculateMaxOrbitDistance(10)).toBe(MAX_DISTANCE_FLOOR);
    });

    it('scales with ideal distance once past the floor', () => {
      const ideal = MAX_DISTANCE_FLOOR; // exactly at the floor
      expect(calculateMaxOrbitDistance(ideal)).toBe(ideal * MAX_DISTANCE_FACTOR);
    });

    it('exceeds framing distance at the supported upper bound (50x50, 100mm padding/side)', () => {
      // Regression: maxDistance used to be hardcoded to 800, which clamped
      // before the framing distance for any baseplate above ~10x10 grid units.
      // GRID_MAX is 50 and PADDING_MAX is 100mm/side, so this is the true
      // worst case the panel can reach.
      const ideal = calculateIdealDistance(50, 50, 42, 100, 100, 100, 100, 45);
      const max = calculateMaxOrbitDistance(ideal);
      expect(max).toBeGreaterThan(ideal);
      expect(max).toBeGreaterThan(800);
    });
  });

  describe('calculateFarPlane', () => {
    it('respects the floor for tiny zoom-out caps', () => {
      expect(calculateFarPlane(10)).toBe(FAR_PLANE_FLOOR);
    });

    it('keeps geometry inside the frustum at the supported upper bound', () => {
      // Regression: with the camera at maxOrbitDistance, the far corner of
      // the slab still has to sit inside the frustum or it clips off-screen.
      const ideal = calculateIdealDistance(50, 50, 42, 100, 100, 100, 100, 45);
      const max = calculateMaxOrbitDistance(ideal);
      const far = calculateFarPlane(max);

      // Bounding sphere of the baseplate footprint (width only, height not framed).
      const halfW = (50 * 42 + 100 + 100) / 2;
      const boundingRadius = Math.sqrt(2 * halfW * halfW);

      // Camera at maxOrbitDistance from center, so the farthest corner of
      // the slab is `max + boundingRadius` from the camera.
      expect(far).toBeGreaterThan(max + boundingRadius);
    });
  });
});

describe('distanceToShowPlate', () => {
  const [WIDTH, DEPTH] = [840, 42];
  const views = [0, 45, 90, 135, 180, 270].flatMap((turn) =>
    [10, 55, 80].map((tilt) => [turn, tilt] as const)
  );

  it.each(views)(
    'keeps a long plate in the window, turned %i and tilted %i degrees',
    (turn, tilt) => {
      const [theta, phi] = [turn, tilt].map((degrees) => (degrees * Math.PI) / 180);
      const eye = turntableOffset(new Spherical(1, phi, theta));
      const distance = distanceToShowPlate(WIDTH, DEPTH, eye.toArray(), 45, 2);
      const parallel = new OrthographicCamera(-600, 600, 300, -300, -5000, 5000);
      parallel.zoom = distanceToOrthoZoom(distance, 45, 600);
      parallel.updateProjectionMatrix();
      for (const camera of [new PerspectiveCamera(45, 2, 0.1, 9000), parallel]) {
        camera.up.set(0, 0, 1);
        camera.position.copy(eye).multiplyScalar(distance);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const at = new Vector3((x * WIDTH) / 2, (y * DEPTH) / 2, 0).project(camera);
          expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeLessThanOrEqual(0.9001);
        }
      }
    }
  );

  it('asks for nothing straight from above', () => {
    expect(distanceToShowPlate(WIDTH, DEPTH, [0, 0, 1], 45, 2)).toBe(0);
  });
});

describe('wholePlateFrame', () => {
  const plates: [string, CutBox][] = [
    ['a small plate with a wide edge on one side', { min: [-21, -21, 0], max: [121, 21, 5] }],
    ['a long plate in five separated pieces', { min: [-210, -21, 0], max: [250, 21, 5] }],
  ];
  const eyes: [string, CameraDirection | undefined][] = [
    ['above', undefined],
    ['the front', [0, -1, 0.3]],
    ['a corner', [1, -1, 0.8]],
  ];

  it.each(plates.flatMap(([plate, body]) => eyes.map((eye) => [plate, ...eye, body] as const)))(
    'keeps %s in the window, seen from %s',
    (_, __, eye, body) => {
      const { center, distance } = wholePlateFrame(body, 2.5, 45, 1.5, eye);
      const camera = new PerspectiveCamera(45, 1.5, 0.1, 9000);
      camera.up.set(0, eye ? 0 : 1, eye ? 1 : 0);
      const away = new Vector3(...(eye ?? [0, 0, 1])).setLength(distance);
      camera.position.set(...center).add(away);
      camera.lookAt(...center);
      camera.updateMatrixWorld();
      const seen = [body.min[0], body.max[0]].flatMap((x) =>
        [body.min[1], body.max[1]].map((y) => new Vector3(x, y, 2.5).project(camera))
      );
      for (const { x, y } of seen) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(0.95);
    }
  );
});
