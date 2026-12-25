import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LinearSRGBColorSpace,
  MathUtils,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { IUniform, Object3D } from 'three';
import { VIEW_AID } from '../cutView/viewAids';
import { LayerMarks } from './layerMarks';
import type { SnowCover } from './snowCover';
import type { SnowField, SnowLayer } from './snowField';
import { NEAR_RIM } from './snowField';
import {
  FLAKE_FRAGMENT,
  FLAKE_VERTEX,
  SETTLED_FRAGMENT,
  SETTLED_VERTEX,
  SHAKEN_VERTEX,
} from './snowShaders';

const TONES = {
  dark: { flake: 0xf3f6fb, lit: 0xf6f8fb, mid: 0xcdd3de, deep: 0x8f99ad },
  light: { flake: 0xffffff, lit: 0xffffff, mid: 0xd9dee7, deep: 0xa4aec0 },
} as const;
const INK = 0x161922;

/** Under the selection tints and labels, and over the edge lines of the model. */
const SETTLED_ORDER = 1;
const FALLING_ORDER = 3;

const SETTLE_SECONDS = 50;
/** After an edit, before it snows as before. */
const QUIET_SECONDS = 1.6;
/** How much still falls right after an edit. */
const CALM = 0.15;
/** How far flakes fall beside the model, and over it. */
/** Settled snow lifts off in the first moment of a shake, and is back by the end. */
const LIFT_SECONDS = 0.5;
/** The part of the snow on the floors that stays down. */
const STAYS = 0.12;
const BACK_FROM_SECONDS = 1.6;
const SHAKE_SECONDS = 6;
/** A shake during another one would throw up snow that is still in the air. */
const NEXT_SHAKE_SECONDS = 2.6;
/** With less snow than this there is nothing to throw up. */
const LEAST_FILL = 0.12;
const LEAST_DEPTH_MM = 0.5;
const ROOM_BESIDE_MM = 190;
const ROOM_ABOVE_MM = 165;

const uniform = <T>(value: T): IUniform<T> => ({ value });
/** The shaders write what the screen shows, so a color takes its channels as they are. */
const paint = (color: Color, hex: number): Color => color.setHex(hex, LinearSRGBColorSpace);
const near = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

function untouchable<T extends Object3D>(object: T, order: number): T {
  object.raycast = () => undefined;
  object.frustumCulled = false;
  object.renderOrder = order;
  return object;
}

function flakes(count: number, random: () => number, from?: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  const seeds = Float32Array.from({ length: count * 4 }, random);
  geometry.setAttribute('position', new BufferAttribute(from ?? new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new BufferAttribute(seeds, 4));
  return geometry;
}

function sheetOf({ position, index, slope, light, depth, late, near }: SnowLayer): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('aSlope', new BufferAttribute(slope, 4));
  geometry.setAttribute('aLight', new BufferAttribute(light, 2));
  geometry.setAttribute('aDepth', new BufferAttribute(depth, 1));
  geometry.setAttribute('aLate', new BufferAttribute(late, 1));
  geometry.setAttribute('aNear', new BufferAttribute(near, 1));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

/** Random places on the snow that lies on floors, or null without any. */
function placesIn(
  layers: readonly SnowLayer[],
  count: number,
  random: () => number
): Float32Array | null {
  const places = layers.flatMap(({ position, depth, near }) =>
    Array.from(depth.keys())
      .filter((i) => near[i] < NEAR_RIM && depth[i] > LEAST_DEPTH_MM)
      .map((i) => [position[i * 3], position[i * 3 + 1], position[i * 3 + 2] + 1] as const)
  );
  if (places.length === 0) return null;
  const at = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) at.set(places[Math.floor(random() * places.length)], i * 3);
  return at;
}

export class SnowScene {
  readonly group = new Group();
  private readonly flakeCount: number;
  private readonly random: () => number;
  private readonly fill = uniform(0);
  /** From 0 to 1, how much of the settled snow a shake leaves lying. */
  private readonly lying = uniform(1);
  private readonly tint = uniform(new Color());
  private readonly tones = {
    uLit: uniform(new Color()),
    uMid: uniform(new Color()),
    uDeep: uniform(new Color()),
  };
  private readonly settled = new ShaderMaterial({
    vertexShader: SETTLED_VERTEX,
    fragmentShader: SETTLED_FRAGMENT,
    side: DoubleSide,
    transparent: true,
    uniforms: {
      ...this.tones,
      uFill: this.fill,
      uLying: this.lying,
      uTint: this.tint,
      uInk: uniform(paint(new Color(), INK)),
    },
  });
  private readonly flake = {
    uTime: uniform(40),
    uFalling: uniform(0),
    uFloor: uniform(0),
    uPixels: uniform(450),
    uRoom: uniform(new Vector3(ROOM_BESIDE_MM, ROOM_BESIDE_MM, ROOM_ABOVE_MM)),
    uHalf: uniform(new Vector2()),
    uCenter: uniform(new Vector2()),
    uColor: uniform(new Color()),
  };
  private readonly falling: Points<BufferGeometry, ShaderMaterial>;
  private readonly age = uniform(SHAKE_SECONDS);
  private readonly rim = uniform(0);
  private readonly shakenMaterial = new ShaderMaterial({
    vertexShader: SHAKEN_VERTEX,
    fragmentShader: FLAKE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uAge: this.age,
      uRim: this.rim,
      uPixels: this.flake.uPixels,
      uCenter: this.flake.uCenter,
      uColor: this.flake.uColor,
    },
  });
  private shaken: Points | null = null;
  private lyingBefore = 1;
  private stir = 0;
  private bare = false;
  private readonly cover: SnowCover;
  private marks: LayerMarks[] = [];
  private sheets: Mesh[] = [];
  private quiet = 0;

  constructor(flakeCount: number, cover: SnowCover, random: () => number = Math.random) {
    this.cover = cover;
    this.flakeCount = flakeCount;
    this.random = random;
    const material = new ShaderMaterial({
      vertexShader: FLAKE_VERTEX,
      fragmentShader: FLAKE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: this.flake,
    });
    this.falling = untouchable(new Points(flakes(flakeCount, random), material), FALLING_ORDER);
    this.group.add(this.falling);
    Object.assign(this.group.userData, VIEW_AID);
  }

  setTone(tone: keyof typeof TONES): void {
    const { flake, lit, mid, deep } = TONES[tone];
    paint(this.flake.uColor.value, flake);
    paint(this.tones.uLit.value, lit);
    paint(this.tones.uMid.value, mid);
    paint(this.tones.uDeep.value, deep);
  }

  /** The height of the drawing buffer, so that flakes keep their size on any screen. */
  setPixels(height: number): void {
    this.flake.uPixels.value = height / 2;
  }

  /** The model changed: the snow on it goes, and it hardly snows for a moment. */
  clear(): void {
    for (const sheet of this.sheets) {
      this.group.remove(sheet);
      sheet.geometry.dispose();
    }
    this.sheets = [];
    this.marks = [];
    this.cover.lay([]);
    this.endShake();
    this.fill.value = 0;
    this.quiet = QUIET_SECONDS;
  }

  settleOn({ layers, half, center, floorZ }: SnowField, topZ: number): void {
    this.clear();
    this.cover.lay(layers.flatMap(({ heights }) => heights ?? []));
    this.sheets = layers.map((layer) => {
      const sheet = new Mesh(sheetOf(layer), this.settled);
      const { heights, position } = layer;
      if (heights) this.marks.push(new LayerMarks(sheet.geometry, heights, position));
      return untouchable(sheet, SETTLED_ORDER);
    });
    this.group.add(...this.sheets);
    const places = placesIn(layers, this.flakeCount, this.random);
    if (places) {
      const points = new Points(flakes(this.flakeCount, this.random, places), this.shakenMaterial);
      this.shaken = untouchable(points, FALLING_ORDER);
      this.shaken.visible = false;
      this.group.add(this.shaken);
    }
    this.rim.value = topZ;
    this.flake.uHalf.value.set(...half);
    this.flake.uCenter.value.set(...center);
    this.flake.uFloor.value = floorZ;
    const beside = ROOM_BESIDE_MM + Math.max(...half);
    this.flake.uRoom.value.set(beside, beside, ROOM_ABOVE_MM + topZ);
  }

  showSettled(visible: boolean): void {
    this.bare = !visible;
    this.cover.hidden = !visible;
    for (const sheet of this.sheets) sheet.visible = visible;
    if (this.shaken) this.shaken.visible = visible && this.age.value < SHAKE_SECONDS;
  }

  /** Throws up the snow on the floors, which then comes down again, as in a snow globe. */
  shake(): void {
    if (!this.shaken || this.bare || this.age.value < NEXT_SHAKE_SECONDS) return;
    if (this.fill.value < LEAST_FILL) return;
    this.lyingBefore = this.lying.value;
    this.age.value = 0;
    this.stir = 1;
    this.shaken.visible = true;
  }

  private endShake(): void {
    this.age.value = SHAKE_SECONDS;
    this.lying.value = 1;
    if (!this.shaken) return;
    this.group.remove(this.shaken);
    this.shaken.geometry.dispose();
    this.shaken = null;
  }

  private advanceShake(seconds: number): void {
    const age = Math.min(SHAKE_SECONDS, this.age.value + seconds);
    this.age.value = age;
    const lifted = MathUtils.smoothstep(age, 0, LIFT_SECONDS);
    const landed = MathUtils.smoothstep(age, BACK_FROM_SECONDS, SHAKE_SECONDS);
    this.lying.value = MathUtils.lerp(MathUtils.lerp(this.lyingBefore, STAYS, lifted), 1, landed);
    if (this.shaken && age === SHAKE_SECONDS) this.shaken.visible = false;
  }

  private advanceMarks(seconds: number): boolean {
    const { marks } = this.cover;
    const last = marks.at(-1);
    if (last) this.tint.value.setStyle(last.color, LinearSRGBColorSpace);
    return this.marks.filter((layer) => layer.advance(this.cover, seconds)).length > 0;
  }

  /** False once nothing would change on the next call. */
  advance(seconds: number, falls: boolean): boolean {
    const goesOn = this.advanceSnow(seconds, falls);
    this.cover.fill = this.fill.value;
    this.cover.lying = this.lying.value;
    return this.advanceMarks(seconds) || goesOn;
  }

  private advanceSnow(seconds: number, falls: boolean): boolean {
    this.quiet = Math.max(0, this.quiet - seconds);
    const { uTime, uFalling } = this.flake;
    const target = falls ? (this.quiet > 0 ? CALM : 1) : 0;
    uFalling.value = near(uFalling.value, target, seconds * (target < uFalling.value ? 3 : 0.5));
    // A shake blows the falling flakes back up for a moment.
    this.stir *= Math.exp(-0.9 * seconds);
    uTime.value += seconds * (1 - 2.6 * this.stir);
    this.falling.visible = uFalling.value > 0;
    if (this.age.value < SHAKE_SECONDS) {
      this.advanceShake(seconds);
      return true;
    }
    const settles = this.sheets.length > 0 && this.fill.value < 1;
    if (settles) this.fill.value = Math.min(1, this.fill.value + seconds / SETTLE_SECONDS);
    return this.falling.visible || falls || settles;
  }

  dispose(): void {
    this.clear();
    this.falling.geometry.dispose();
    this.falling.material.dispose();
    this.settled.dispose();
    this.shakenMaterial.dispose();
  }
}
