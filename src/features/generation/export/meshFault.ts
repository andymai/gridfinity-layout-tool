const HEADER_BYTES = 80;
const COUNT_BYTES = 4;
const TRIANGLE_BYTES = 50;
const VERTEX_OFFSET = 12;

const TOLERANCE_MM = 0.0001;
const CELL_MM = 2 * TOLERANCE_MM;
const EMPTY = -1;

export interface MeshFault {
  readonly openEdges: number;
  readonly volume: number;
}

export function findMeshFault(stl: ArrayBuffer): MeshFault | null {
  const view = new DataView(stl);
  if (stl.byteLength < HEADER_BYTES + COUNT_BYTES) return null;
  const count = view.getUint32(HEADER_BYTES, true);
  if (count === 0 || stl.byteLength < HEADER_BYTES + COUNT_BYTES + count * TRIANGLE_BYTES) {
    return null;
  }

  const points = new PointWelder(count * 3);
  const ids = new Int32Array(count * 3);
  const corners = new Float64Array(9);
  const forward = new Float64Array(count * 3);
  const backward = new Float64Array(count * 3);
  let edges = 0;
  let volume = 0;

  for (let t = 0; t < count; t++) {
    const offset = HEADER_BYTES + COUNT_BYTES + t * TRIANGLE_BYTES + VERTEX_OFFSET;
    for (let k = 0; k < 9; k++) corners[k] = view.getFloat32(offset + k * 4, true);
    const a = points.id(corners[0], corners[1], corners[2]);
    const b = points.id(corners[3], corners[4], corners[5]);
    const c = points.id(corners[6], corners[7], corners[8]);
    ids[t * 3] = a;
    ids[t * 3 + 1] = b;
    ids[t * 3 + 2] = c;
    if (a === b || b === c || a === c) continue;
    volume +=
      (corners[0] * (corners[4] * corners[8] - corners[5] * corners[7]) -
        corners[1] * (corners[3] * corners[8] - corners[5] * corners[6]) +
        corners[2] * (corners[3] * corners[7] - corners[4] * corners[6])) /
      6;
  }

  const span = points.size;
  for (let t = 0; t < count; t++) {
    const a = ids[t * 3];
    const b = ids[t * 3 + 1];
    const c = ids[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    forward[edges] = a * span + b;
    backward[edges++] = b * span + a;
    forward[edges] = b * span + c;
    backward[edges++] = c * span + b;
    forward[edges] = c * span + a;
    backward[edges++] = a * span + c;
  }

  const openEdges = countOpenEdges(
    forward.subarray(0, edges).sort(),
    backward.subarray(0, edges).sort()
  );
  if (edges === 0 || openEdges > 0 || volume <= 0) return { openEdges, volume };
  return null;
}

function countOpenEdges(forward: Float64Array, backward: Float64Array): number {
  let open = 0;
  let j = 0;
  for (let i = 0; i < forward.length;) {
    const key = forward[i];
    let same = 0;
    while (i < forward.length && forward[i] === key) {
      same++;
      i++;
    }
    while (j < backward.length && backward[j] < key) j++;
    let opposite = 0;
    while (j < backward.length && backward[j] === key) {
      opposite++;
      j++;
    }
    if (same !== 1 || opposite !== 1) open += same;
  }
  return open;
}

class PointWelder {
  private readonly mask: number;
  private readonly cellX: Int32Array;
  private readonly cellY: Int32Array;
  private readonly cellZ: Int32Array;
  private readonly cellHead: Int32Array;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly next: Int32Array;
  size = 0;

  constructor(capacity: number) {
    let slots = 1;
    while (slots < capacity * 2) slots *= 2;
    this.mask = slots - 1;
    this.cellX = new Int32Array(slots);
    this.cellY = new Int32Array(slots);
    this.cellZ = new Int32Array(slots);
    this.cellHead = new Int32Array(slots).fill(EMPTY);
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
    this.z = new Float64Array(capacity);
    this.next = new Int32Array(capacity);
  }

  id(x: number, y: number, z: number): number {
    const fx = x / CELL_MM;
    const fy = y / CELL_MM;
    const fz = z / CELL_MM;
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    const cz = Math.floor(fz);
    const nx = fx - cx < 0.5 ? cx - 1 : cx + 1;
    const ny = fy - cy < 0.5 ? cy - 1 : cy + 1;
    const nz = fz - cz < 0.5 ? cz - 1 : cz + 1;
    for (let k = 0; k < 8; k++) {
      const slot = this.slot(k & 1 ? nx : cx, k & 2 ? ny : cy, k & 4 ? nz : cz);
      for (let v = this.cellHead[slot]; v !== EMPTY; v = this.next[v]) {
        if (
          Math.abs(this.x[v] - x) <= TOLERANCE_MM &&
          Math.abs(this.y[v] - y) <= TOLERANCE_MM &&
          Math.abs(this.z[v] - z) <= TOLERANCE_MM
        ) {
          return v;
        }
      }
    }
    const slot = this.slot(cx, cy, cz);
    const v = this.size++;
    this.x[v] = x;
    this.y[v] = y;
    this.z[v] = z;
    this.next[v] = this.cellHead[slot];
    this.cellX[slot] = cx;
    this.cellY[slot] = cy;
    this.cellZ[slot] = cz;
    this.cellHead[slot] = v;
    return v;
  }

  private slot(cx: number, cy: number, cz: number): number {
    let slot =
      (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(cz, 83492791)) & this.mask;
    while (this.cellHead[slot] !== EMPTY) {
      if (this.cellX[slot] === cx && this.cellY[slot] === cy && this.cellZ[slot] === cz) {
        return slot;
      }
      slot = (slot + 1) & this.mask;
    }
    return slot;
  }
}
