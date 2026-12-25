import type { BufferGeometry, Mesh, Object3D, ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { isViewAid } from '../cutView/viewAids';
import type { Grid } from './heightGrid';
import type { SnowField, SnowLayer } from './snowField';
import { SnowCover } from './snowCover';
import { SnowScene } from './snowScene';

const GRID: Grid = { cell: 1, nx: 3, ny: 1, ox: 0, oy: 0 };
const LAYER: SnowLayer = {
  position: new Float32Array(9),
  index: Uint32Array.of(0, 1, 2),
  slope: new Float32Array(12),
  light: new Float32Array(6),
  depth: new Float32Array(3),
  late: new Float32Array(3),
  near: new Float32Array(3),
  heights: {
    grid: GRID,
    top: new Float32Array(3),
    depth: new Float32Array(3),
    late: new Float32Array(3),
    melted: new Float32Array(3),
    lack: new Float32Array(3),
    cells: Uint32Array.of(0, 1, 2),
    loose: 1,
  },
};
const FIELD: SnowField = {
  layers: [LAYER],
  half: [21, 21],
  center: [0, 0],
  floorZ: 6,
};

const sheets = (scene: SnowScene): readonly Object3D[] =>
  scene.group.children.filter((child) => (child as Partial<Mesh>).isMesh);

const sceneOf = (): SnowScene => new SnowScene(4, new SnowCover());

/** Runs until it stops, or for this many seconds. */
function run(scene: SnowScene, seconds: number, falls: boolean): number {
  let time = 0;
  while (time < seconds && scene.advance(0.1, falls)) time += 0.1;
  return time;
}

describe('SnowScene', () => {
  it('stays out of pictures and model files', () => {
    expect(isViewAid(sceneOf().group)).toBe(true);
  });

  it('settles on a model, and goes when the model changes', () => {
    const scene = sceneOf();
    scene.settleOn(FIELD, 21);
    expect(sheets(scene)).toHaveLength(1);
    scene.settleOn(FIELD, 21);
    expect(sheets(scene)).toHaveLength(1);
    scene.clear();
    expect(sheets(scene)).toHaveLength(0);
  });

  it('snows less for a moment after a change, and not again when the snow lands', () => {
    const scene = sceneOf();
    const flakes = scene.group.children[0] as Mesh<BufferGeometry, ShaderMaterial>;
    const falling = (): number => flakes.material.uniforms.uFalling.value as number;
    run(scene, 5, true);
    expect(falling()).toBe(1);
    scene.clear();
    run(scene, 1, true);
    expect(falling()).toBeCloseTo(0.15);
    run(scene, 5, true);
    scene.settleOn(FIELD, 21);
    run(scene, 1, true);
    expect(falling()).toBe(1);
  });

  it('hides settled snow and shows it again', () => {
    const scene = sceneOf();
    scene.settleOn(FIELD, 21);
    scene.showSettled(false);
    expect(sheets(scene)[0].visible).toBe(false);
    scene.showSettled(true);
    expect(sheets(scene)[0].visible).toBe(true);
  });

  describe('shake', () => {
    const DEEP: SnowField = { ...FIELD, layers: [{ ...LAYER, depth: Float32Array.of(2, 2, 2) }] };
    const inTheAir = (scene: SnowScene): boolean =>
      scene.group.children.some((child) => 'isPoints' in child && child.visible);
    const settledFor = (seconds: number, field = DEEP): SnowScene => {
      const scene = sceneOf();
      scene.settleOn(field, 21);
      scene.showSettled(true);
      run(scene, seconds, false);
      return scene;
    };

    it('throws snow up, and it comes to rest again', () => {
      const scene = settledFor(200);
      expect(scene.advance(0.1, false)).toBe(false);
      scene.shake();
      expect(inTheAir(scene)).toBe(true);
      run(scene, 200, false);
      expect(inTheAir(scene)).toBe(false);
      expect(scene.advance(0.1, false)).toBe(false);
    });

    it('does nothing before snow lies there, on a thin dusting, or on a bare model', () => {
      const early = settledFor(1);
      early.shake();
      expect(inTheAir(early)).toBe(false);
      const thin = settledFor(200, FIELD);
      thin.shake();
      expect(inTheAir(thin)).toBe(false);
      const bare = settledFor(200);
      bare.showSettled(false);
      bare.shake();
      expect(inTheAir(bare)).toBe(false);
    });

    it('keeps all of the snow through several shakes', () => {
      const scene = settledFor(200);
      for (let i = 0; i < 4; i++) {
        scene.shake();
        run(scene, 3, false);
      }
      // Full again, it has nothing more to settle once the last shake is over.
      expect(run(scene, 200, false)).toBeLessThan(6);
    });

    it('takes up from what lies there when another one follows', () => {
      const scene = settledFor(200);
      const [sheet] = sheets(scene) as readonly Mesh<BufferGeometry, ShaderMaterial>[];
      const lying = (): number => sheet.material.uniforms.uLying.value as number;
      scene.shake();
      run(scene, 3, false);
      const before = lying();
      expect(before).toBeLessThan(0.6);
      scene.shake();
      scene.advance(0.033, false);
      expect(lying()).toBeLessThanOrEqual(before);
      run(scene, 200, false);
      expect(lying()).toBe(1);
    });

    it('ends when the model changes', () => {
      const scene = settledFor(200);
      scene.shake();
      scene.clear();
      expect(inTheAir(scene)).toBe(false);
    });
  });

  it('comes to rest once nothing falls and all has settled', () => {
    const scene = sceneOf();
    run(scene, 5, true);
    scene.settleOn(FIELD, 21);
    const rested = run(scene, 200, false);
    expect(rested).toBeGreaterThan(40);
    expect(rested).toBeLessThan(60);
  });

  it('does not rest while snow falls', () => {
    expect(run(sceneOf(), 30, true)).toBeGreaterThanOrEqual(30);
  });
});
