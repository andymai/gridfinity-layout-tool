import {
  BufferAttribute,
  BufferGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { IUniform, Object3D } from 'three';
import type { Dents } from './dents';
import type { Scoop, SnowCover } from './snowCover';
import { BALL_FRAGMENT, BALL_VERTEX, FLAKE_FRAGMENT, PUFF_VERTEX } from './snowShaders';

const RADIUS_MM = 3;
const FALL_MM_PER_S2 = 260;
const FASTEST_MM_PER_S = 320;
const HOLE_MM = 9;
const HOLE = 0.8;
const MOUND_MM = 8;
const MOUND = 0.3;
/** A long step would take a fast ball through a thin wall. */
const LONGEST_STEP_MM = 0.5;
/** Further below the top of something than this, it hit the side. */
const SIDE_MM = 4;
const PUFF_SECONDS = 0.8;
const PUFF_GRAINS = 46;
/** One where it is picked up, and one where it lands. */
const PUFFS = 2;
const TURNS_RAD_PER_S = 7;

interface Puff {
  readonly points: Points;
  readonly age: IUniform<number>;
  readonly from: Vector3;
  readonly scale: IUniform<number>;
}

interface Paints {
  readonly tones: Record<string, IUniform>;
  readonly pixels: IUniform<number>;
  readonly flake: IUniform;
  readonly order: number;
}

/** The snowball that someone holds or threw. There is one at a time. */
export class Snowballs {
  readonly group = new Group();
  private readonly cover: SnowCover;
  private readonly random: () => number;
  private readonly ball: Mesh<IcosahedronGeometry, ShaderMaterial>;
  private readonly puffs: readonly Puff[];
  private dents: Dents | null = null;
  private speed: Vector3 | null = null;
  /** Snow is coarser on a large model, and the ball grows with it. */
  private scale = 1;

  constructor(
    cover: SnowCover,
    { tones, pixels, flake, order }: Paints,
    random: () => number = Math.random
  ) {
    this.cover = cover;
    this.random = random;
    this.ball = new Mesh(
      new IcosahedronGeometry(RADIUS_MM, 12),
      new ShaderMaterial({
        vertexShader: BALL_VERTEX,
        fragmentShader: BALL_FRAGMENT,
        uniforms: tones,
      })
    );
    const grains = this.grains();
    this.puffs = Array.from({ length: PUFFS }, () => {
      const age = { value: PUFF_SECONDS };
      const from = new Vector3();
      const scale = { value: 1 };
      const material = new ShaderMaterial({
        vertexShader: PUFF_VERTEX,
        fragmentShader: FLAKE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uAge: age,
          uFrom: { value: from },
          uScale: scale,
          uPixels: pixels,
          uColor: flake,
        },
      });
      return { points: new Points(grains, material), age, from, scale };
    });
    const parts: Object3D[] = [this.ball, ...this.puffs.map(({ points }) => points)];
    for (const part of parts) {
      part.raycast = () => undefined;
      part.frustumCulled = false;
      part.renderOrder = order;
      part.visible = false;
    }
    this.group.add(...parts);
  }

  private grains(): BufferGeometry {
    const speed = new Float32Array(PUFF_GRAINS * 3);
    const seeds = Float32Array.from({ length: PUFF_GRAINS * 4 }, this.random);
    for (let i = 0; i < PUFF_GRAINS; i++) {
      const way = this.random() * 2 * Math.PI;
      const out = 10 + this.random() * 34;
      speed.set([Math.cos(way) * out, Math.sin(way) * out, 14 + this.random() * 46], i * 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(speed, 3));
    geometry.setAttribute('aSeed', new BufferAttribute(seeds, 4));
    return geometry;
  }

  /** The snow to take from, or null once there is none. A ball of the old snow goes. */
  lieOn(dents: Dents | null): void {
    this.dents = dents;
    this.ball.visible = false;
    this.speed = null;
    for (const { points, age } of this.puffs) {
      points.visible = false;
      age.value = PUFF_SECONDS;
    }
  }

  pickUp({ at, scale }: Scoop): void {
    this.scale = scale;
    this.speed = null;
    this.ball.scale.setScalar(scale);
    this.ball.visible = true;
    this.dents?.make(at.x, at.y, HOLE_MM * scale, HOLE);
    this.puff(at);
    this.carry(at);
  }

  carry({ x, y, z }: Vector3): void {
    const lowest = this.cover.surfaceAt(x, y) + RADIUS_MM * this.scale;
    this.ball.position.set(x, y, Math.max(z, lowest));
  }

  letGo(speed: Vector3): void {
    if (!this.ball.visible) return;
    this.speed = speed.clone().clampLength(0, FASTEST_MM_PER_S * this.scale);
  }

  private puff(at: Vector3): void {
    const oldest = this.puffs.reduce((a, b) => (b.age.value > a.age.value ? b : a));
    oldest.from.copy(at);
    oldest.scale.value = this.scale;
    oldest.age.value = 0;
    oldest.points.visible = true;
  }

  private fly(speed: Vector3, seconds: number): void {
    const { position } = this.ball;
    this.ball.rotation.x += TURNS_RAD_PER_S * seconds;
    this.ball.rotation.y += TURNS_RAD_PER_S * 0.6 * seconds;
    const fall = FALL_MM_PER_S2 * this.scale * seconds;
    const longest = LONGEST_STEP_MM * this.scale;
    const steps = Math.max(1, Math.ceil(((speed.length() + fall) * seconds) / longest));
    for (let i = 0; i < steps; i++) {
      speed.z -= fall / steps;
      position.addScaledVector(speed, seconds / steps);
      const below = this.cover.surfaceAt(position.x, position.y);
      if (position.z > below + (RADIUS_MM * this.scale) / 2) continue;
      if (position.z > below - SIDE_MM * this.scale) {
        this.dents?.make(position.x, position.y, MOUND_MM * this.scale, -MOUND);
        position.z = below + 1;
      }
      this.puff(position);
      this.ball.visible = false;
      this.speed = null;
      return;
    }
  }

  /** False once nothing moves. A ball that is held moves with the pointer. */
  advance(seconds: number): boolean {
    let isMoving = this.speed !== null;
    if (this.speed) this.fly(this.speed, seconds);
    for (const { points, age } of this.puffs) {
      if (!points.visible) continue;
      age.value += seconds;
      points.visible = age.value < PUFF_SECONDS;
      isMoving = true;
    }
    return isMoving;
  }

  /** The ball is in the air, where each frame counts. */
  get flies(): boolean {
    return this.speed !== null;
  }

  dispose(): void {
    this.ball.geometry.dispose();
    this.ball.material.dispose();
    for (const { points } of this.puffs) {
      points.geometry.dispose();
      (points.material as ShaderMaterial).dispose();
    }
  }
}
