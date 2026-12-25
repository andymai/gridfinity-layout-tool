import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { IUniform, Object3D } from 'three';
import { VIEW_AID } from '../cutView/viewAids';
import type { SnowField, SnowLayer } from './snowField';
import { FLAKE_FRAGMENT, FLAKE_VERTEX, SETTLED_FRAGMENT, SETTLED_VERTEX } from './snowShaders';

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
const ROOM_BESIDE_MM = 190;
const ROOM_ABOVE_MM = 165;

const uniform = <T>(value: T): IUniform<T> => ({ value });
/** The shaders write what the screen shows, so a color takes its channels as they are. */
const paint = (color: Color, hex: number): Color => color.setHex(hex, LinearSRGBColorSpace);
const near = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Nothing on the page can point at snow. */
function untouchable<T extends Object3D>(object: T, order: number): T {
  object.raycast = () => undefined;
  object.frustumCulled = false;
  object.renderOrder = order;
  return object;
}

function flakes(count: number, random: () => number): BufferGeometry {
  const geometry = new BufferGeometry();
  const seeds = Float32Array.from({ length: count * 4 }, random);
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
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

/** The snow of one preview. `advance` moves it on, and the caller draws it. */
export class SnowScene {
  readonly group = new Group();
  private readonly fill = uniform(0);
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
    uniforms: { ...this.tones, uFill: this.fill, uInk: uniform(paint(new Color(), INK)) },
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
  private sheets: Mesh[] = [];
  private quiet = 0;

  constructor(flakeCount: number, random: () => number = Math.random) {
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
    this.fill.value = 0;
    this.quiet = QUIET_SECONDS;
  }

  settleOn({ layers, half, center, floorZ }: SnowField, topZ: number): void {
    this.clear();
    this.sheets = layers.map((layer) =>
      untouchable(new Mesh(sheetOf(layer), this.settled), SETTLED_ORDER)
    );
    this.group.add(...this.sheets);
    this.flake.uHalf.value.set(...half);
    this.flake.uCenter.value.set(...center);
    this.flake.uFloor.value = floorZ;
    const beside = ROOM_BESIDE_MM + Math.max(...half);
    this.flake.uRoom.value.set(beside, beside, ROOM_ABOVE_MM + topZ);
  }

  showSettled(visible: boolean): void {
    for (const sheet of this.sheets) sheet.visible = visible;
  }

  /** False once nothing would change on the next call. */
  advance(seconds: number, falls: boolean): boolean {
    this.quiet = Math.max(0, this.quiet - seconds);
    const { uTime, uFalling } = this.flake;
    const target = falls ? (this.quiet > 0 ? CALM : 1) : 0;
    uFalling.value = near(uFalling.value, target, seconds * (target < uFalling.value ? 3 : 0.5));
    uTime.value += seconds;
    this.falling.visible = uFalling.value > 0;
    const settles = this.sheets.length > 0 && this.fill.value < 1;
    if (settles) this.fill.value = Math.min(1, this.fill.value + seconds / SETTLE_SECONDS);
    return this.falling.visible || falls || settles;
  }

  dispose(): void {
    this.clear();
    this.falling.geometry.dispose();
    this.falling.material.dispose();
    this.settled.dispose();
  }
}
