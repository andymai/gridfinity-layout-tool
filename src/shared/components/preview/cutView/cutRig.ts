import type { Camera, Intersection, Material, Object3D } from 'three';
import {
  AlwaysStencilFunc,
  BackSide,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DecrementWrapStencilOp,
  DoubleSide,
  FrontSide,
  Group,
  IncrementWrapStencilOp,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  Plane,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { cutOutline } from './cutOutline';
import type { CutBox, CutPlaneEquation } from './cutPlacement';
import { sideOfCut } from './cutPlacement';
import type { ShownModel } from './shownModel';
import { boxAround, shownModel } from './shownModel';
import { CUT_COUNT_BITS } from './stencilBits';
import { isPartOfViewAid, VIEW_AID } from './viewAids';

export interface CutColors {
  readonly face: string;
  readonly hatch: string;
  readonly outline: string;
  readonly ghost: string;
  readonly frame: string;
}

const STENCIL_ORDER = 0.1;
const FACE_ORDER = 0.2;
const LINE_ORDER = 1;

const FRAME_MARGIN_MM = 5;
const HATCH_PX = 9;
const OPEN_MESH_RATIO = 1e-5;
const NO_RAYCAST = (): void => {};

const FACE_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FACE_FRAGMENT = /* glsl */ `
  uniform vec3 face;
  uniform vec3 hatch;
  uniform vec3 across;
  uniform float spacing;
  varying vec3 vWorld;
  void main() {
    float turn = dot(vWorld, across) / spacing;
    float pixels = (0.5 - abs(fract(turn) - 0.5)) / fwidth(turn);
    float ink = 1.0 - smoothstep(0.3, 1.1, pixels);
    gl_FragColor = vec4(mix(face, hatch, ink), 1.0);
    #include <colorspace_fragment>
  }
`;

const closedMeshes = new WeakMap<BufferGeometry, boolean>();

/**
 * Filling the cut counts surfaces along each line of sight, which an open mesh
 * gets wrong across the whole view. The faces of a closed mesh cancel out, and
 * each axis alone gives its volume: a tube with no ends passes only the first.
 * Neither needs the triangles to meet at their corners, which ours do not.
 */
export function isClosedMesh(geometry: BufferGeometry): boolean {
  const known = closedMeshes.get(geometry);
  if (known !== undefined) return known;
  const p = geometry.getAttribute('position').array;
  const index = geometry.index?.array ?? null;
  const count = index ? index.length : p.length / 3;
  const sum = [0, 0, 0];
  const moment = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  let reach = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = (index ? index[i] : i) * 3;
    const b = (index ? index[i + 1] : i + 1) * 3;
    const c = (index ? index[i + 2] : i + 2) * 3;
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    sum[0] += x;
    sum[1] += y;
    sum[2] += z;
    total += Math.hypot(x, y, z);
    for (let axis = 0; axis < 3; axis++) {
      const at = (p[a + axis] + p[b + axis] + p[c + axis]) / 3 - p[axis];
      reach = Math.max(reach, Math.abs(at));
      moment[axis * 3] += at * x;
      moment[axis * 3 + 1] += at * y;
      moment[axis * 3 + 2] += at * z;
    }
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = moment;
  const closed =
    total > 0 &&
    Math.hypot(sum[0], sum[1], sum[2]) < total * OPEN_MESH_RATIO &&
    Math.hypot(xy, xz, yx, yz, zx, zy, xx - yy, yy - zz) < total * reach * OPEN_MESH_RATIO;
  closedMeshes.set(geometry, closed);
  return closed;
}

function isUnder(object: Object3D, ancestor: Object3D | null): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

/**
 * Hides hits on the half that the cut took away, but not on the cut's own handle.
 * The compartments are picked on a plane over the model, and those that a cut from
 * the top lays open still show.
 */
export function hitsOnKeptHalf(
  hits: Intersection[],
  plane: CutPlaneEquation,
  model: Object3D | null
): Intersection[] {
  return hits.filter(
    ({ object, point }) =>
      isPartOfViewAid(object) ||
      sideOfCut(plane, point) >= 0 ||
      (plane.normal.z !== 0 && !isUnder(object, model))
  );
}

/**
 * Draws a model cut open: it clips the model's own materials, fills the cut,
 * outlines it, and shows the half that is gone as a ghost.
 */
export class CutRig {
  readonly group = new Group();
  /** Where the drag handle goes: the middle of the frame's top, or of its right side. */
  readonly handleAt = new Vector3();

  private readonly clipped = new Set<Material>();
  private readonly kept = new Plane();
  private readonly gone = this.kept.clone().negate();
  private readonly keptPlanes = [this.kept];
  private readonly gonePlanes = [this.gone];
  private readonly box = new Box3();
  private readonly copies = new Group();
  private signature: number[] = [];
  private solids: Mesh[] = [];
  private stale = true;

  private readonly stencilBack = this.stencilMaterial(true);
  private readonly stencilFront = this.stencilMaterial(false);
  private readonly ghostFace = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.035,
    depthWrite: false,
    side: FrontSide,
    clippingPlanes: this.gonePlanes,
  });
  private readonly ghostLine = new LineBasicMaterial({
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    clippingPlanes: this.gonePlanes,
  });
  private readonly faceMaterial = new ShaderMaterial({
    vertexShader: FACE_VERTEX,
    fragmentShader: FACE_FRAGMENT,
    uniforms: {
      face: { value: new Color() },
      hatch: { value: new Color() },
      across: { value: new Vector3() },
      spacing: { value: 1 },
    },
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: NotEqualStencilFunc,
    stencilFuncMask: CUT_COUNT_BITS,
    stencilWriteMask: CUT_COUNT_BITS,
    toneMapped: false,
  });
  private readonly face = new Mesh(new PlaneGeometry(1, 1), this.faceMaterial);
  private readonly outline = new LineSegments(new BufferGeometry(), new LineBasicMaterial());
  private readonly frame = new LineLoop(new BufferGeometry(), new LineBasicMaterial());

  constructor() {
    this.group.userData = { ...VIEW_AID };
    this.face.renderOrder = FACE_ORDER;
    this.outline.renderOrder = LINE_ORDER;
    this.frame.renderOrder = LINE_ORDER;
    for (const object of [this.face, this.outline, this.frame]) {
      object.raycast = NO_RAYCAST;
      object.frustumCulled = false;
    }
    this.group.add(this.copies, this.face, this.outline, this.frame);
  }

  setColors(colors: CutColors): void {
    (this.faceMaterial.uniforms.face.value as Color).set(colors.face);
    (this.faceMaterial.uniforms.hatch.value as Color).set(colors.hatch);
    this.outline.material.color.set(colors.outline);
    this.frame.material.color.set(colors.frame);
    this.ghostFace.color.set(colors.ghost);
    this.ghostLine.color.set(colors.ghost);
  }

  setPlane(plane: CutPlaneEquation): void {
    const { x, y, z } = plane.normal;
    if (this.kept.constant === plane.constant && this.kept.normal.equals(plane.normal)) return;
    this.kept.normal.set(x, y, z);
    this.kept.constant = plane.constant;
    this.gone.copy(this.kept).negate();
    this.stale = true;
  }

  /**
   * Follows the model as it is now. Call it before each frame. Returns the
   * model's box when that changed.
   */
  sync(model: Object3D): CutBox | null {
    const found = shownModel(model, (materials) => {
      for (const material of materials) {
        material.clippingPlanes = this.keptPlanes;
        this.clipped.add(material);
      }
    });
    const signature: number[] = [];
    for (const object of [...found.solids, ...found.lines]) {
      object.updateWorldMatrix(true, false);
      signature.push(object.geometry.id, ...object.matrixWorld.elements);
    }
    const changed =
      signature.length !== this.signature.length ||
      signature.some((value, i) => value !== this.signature[i]);
    if (changed) {
      this.signature = signature;
      this.solids = found.solids;
      this.copyModel(found);
      this.stale = true;
    }
    if (this.stale) {
      this.stale = false;
      this.placeFace();
      this.drawOutline();
    }
    if (!changed || this.box.isEmpty()) return null;
    const { min, max } = this.box;
    return { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] };
  }

  /** Keeps the hatching the same size on screen at every zoom. */
  setScale(camera: Camera, viewportHeight: number): void {
    this.faceMaterial.uniforms.spacing.value =
      2 ** Math.round(Math.log2(HATCH_PX * mmPerPixel(camera, this.face.position, viewportHeight)));
  }

  /** Frees what the rig drew with. The next `sync` draws it all again. */
  dispose(): void {
    this.signature = [];
    this.copies.clear();
    for (const material of this.clipped) material.clippingPlanes = null;
    this.clipped.clear();
    for (const material of [this.stencilBack, this.stencilFront, this.ghostFace, this.ghostLine]) {
      material.dispose();
    }
    for (const object of [this.face, this.outline, this.frame]) {
      object.geometry.dispose();
      object.material.dispose();
    }
  }

  private stencilMaterial(back: boolean): MeshBasicMaterial {
    const op = back ? IncrementWrapStencilOp : DecrementWrapStencilOp;
    return new MeshBasicMaterial({
      side: back ? BackSide : FrontSide,
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
      clippingPlanes: this.keptPlanes,
      stencilWrite: true,
      stencilFunc: AlwaysStencilFunc,
      stencilFuncMask: CUT_COUNT_BITS,
      stencilWriteMask: CUT_COUNT_BITS,
      stencilFail: op,
      stencilZFail: op,
      stencilZPass: op,
    });
  }

  private copyModel(found: ShownModel): void {
    this.copies.clear();
    boxAround(found.solids, this.box);
    const place = (copy: Mesh | LineSegments, source: Object3D, order: number): void => {
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(source.matrixWorld);
      copy.renderOrder = order;
      copy.raycast = NO_RAYCAST;
      this.copies.add(copy);
    };
    for (const solid of found.solids) {
      const { geometry } = solid;
      if (isClosedMesh(geometry)) {
        place(new Mesh(geometry, this.stencilBack), solid, STENCIL_ORDER);
        place(new Mesh(geometry, this.stencilFront), solid, STENCIL_ORDER);
      }
      place(new Mesh(geometry, this.ghostFace), solid, LINE_ORDER);
    }
    for (const lines of found.lines) {
      place(new LineSegments(lines.geometry, this.ghostLine), lines, LINE_ORDER);
    }
  }

  private placeFace(): void {
    if (this.box.isEmpty()) return;
    const { normal } = this.kept;
    const center = this.box.getCenter(new Vector3());
    const size = this.box.getSize(new Vector3()).addScalar(FRAME_MARGIN_MM * 2);
    this.kept.projectPoint(center, this.face.position);
    this.face.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
    this.face.scale.setScalar(size.length());

    const flat = new Vector3(1, 1, 1).sub(
      new Vector3(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z))
    );
    (this.faceMaterial.uniforms.across.value as Vector3).copy(flat).normalize();

    const right = normal.x === 0 ? new Vector3(size.x / 2, 0, 0) : new Vector3(0, size.y / 2, 0);
    const up = normal.z === 0 ? new Vector3(0, 0, size.z / 2) : new Vector3(0, size.y / 2, 0);
    const at = this.face.position;
    this.frame.geometry.setFromPoints([
      at.clone().sub(right).sub(up),
      at.clone().add(right).sub(up),
      at.clone().add(right).add(up),
      at.clone().sub(right).add(up),
    ]);
    this.handleAt.copy(at).add(normal.z === 0 ? up : right);
  }

  private drawOutline(): void {
    const points: number[] = [];
    const inverse = new Matrix4();
    for (const solid of this.solids) {
      const { geometry, matrixWorld } = solid;
      const local = this.kept.clone().applyMatrix4(inverse.copy(matrixWorld).invert());
      const cut = cutOutline(
        geometry.getAttribute('position').array,
        geometry.index?.array ?? null,
        local
      );
      const point = new Vector3();
      for (let i = 0; i < cut.length; i += 3) {
        point.set(cut[i], cut[i + 1], cut[i + 2]).applyMatrix4(matrixWorld);
        points.push(point.x, point.y, point.z);
      }
    }
    this.outline.geometry.dispose();
    this.outline.geometry = new BufferGeometry().setAttribute(
      'position',
      new BufferAttribute(Float32Array.from(points), 3)
    );
  }
}

/** World millimeters that one CSS pixel covers at `at`, in either projection. */
export function mmPerPixel(camera: Camera, at: Vector3, viewportHeight: number): number {
  const view = at.clone().applyMatrix4(camera.matrixWorldInverse);
  const clipHeight = camera.projectionMatrix.elements[5];
  const w = camera.projectionMatrix.elements[15] === 1 ? 1 : Math.max(1, -view.z);
  return (2 * w) / (clipHeight * Math.max(1, viewportHeight));
}
