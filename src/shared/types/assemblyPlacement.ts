/**
 * World-placement math for a Workshop assembly — the ONE statement of how a
 * part tree flattens into placed instances. The proxy scene and the worker
 * generator both consume this; a divergence here IS preview-vs-export drift.
 *
 * Frame: origin at the base's bottom-left corner, mm, Z-up, z = 0 at the
 * base floor's top face (the root seat plane).
 */
import type { AssemblyPartNode, AssemblyStructure, CutterProfile } from '@/shared/types/assembly';
import type { ItemEnvelope } from '@/shared/types/item';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';

const DEG = Math.PI / 180;

/**
 * The most placed parts in one build, array copies and mirrored twins included.
 * A full build with one full array and a twin for each part reaches it exactly.
 * MIRROR: `MAX_ASSEMBLY_COPIES` in api/_lib/assemblyValidation.ts.
 */
export const MAX_ASSEMBLY_COPIES = 32_768;

/** The number of parts `resolvePlacedParts` places, without placing them. */
export function countPlacedCopies(parts: readonly AssemblyPartNode[]): number {
  const count = (nodes: readonly AssemblyPartNode[], isRoot: boolean): number =>
    nodes.reduce((sum, node) => {
      const copies = (node.array?.count ?? 1) * (isRoot && node.mirror ? 2 : 1);
      return sum + copies * (1 + count(node.children, false));
    }, 0);
  return count(parts, true);
}

/** Height of the part's top face above its own seat — the child seat plane. */
export function partSeatHeight(node: AssemblyPartNode): number {
  switch (node.type) {
    case 'post':
      return node.params.height;
    case 'fin':
      return node.params.height;
    case 'block':
      return node.params.height;
    case 'tube':
      return node.params.height;
    case 'cradle':
      return node.params.height;
    case 'hook': {
      const { stemHeight, lipHeight, thickness } = node.params;
      return Math.max(stemHeight, stemHeight - thickness + lipHeight);
    }
    case 'arch':
      return node.params.height;
    case 'comb':
      return node.params.height;
    case 'riser':
      return node.params.stepCount * node.params.stepHeight;
    case 'boreBank':
      return node.params.height;
    case 'cutter':
      return 0;
  }
}

/** XY footprint extents (mm) used for drag planes and ghost outlines. */
export function partFootprint(node: AssemblyPartNode): { w: number; d: number } {
  switch (node.type) {
    case 'post':
      return { w: node.params.diameter, d: node.params.diameter };
    case 'fin':
      return { w: node.params.length, d: node.params.thickness };
    case 'block':
      return { w: node.params.width, d: node.params.depth };
    case 'tube': {
      const outer = node.params.boreDiameter + 2 * node.params.wall;
      return { w: outer, d: outer };
    }
    case 'cradle':
      return { w: node.params.length, d: node.params.width };
    case 'hook':
      return { w: node.params.width, d: node.params.reach };
    case 'arch': {
      const { span, uprightThickness, depth } = node.params;
      return { w: span + 2 * uprightThickness, d: depth };
    }
    case 'comb':
      return { w: node.params.width, d: node.params.depth };
    case 'riser':
      return { w: node.params.width, d: node.params.stepCount * node.params.stepDepth };
    case 'boreBank':
      return { w: node.params.width, d: node.params.depth };
    case 'cutter':
      return cutterFootprint(node.params.profile);
  }
}

function cutterFootprint(profile: CutterProfile): { w: number; d: number } {
  switch (profile.shape) {
    case 'circle':
      return { w: profile.diameter, d: profile.diameter };
    case 'rectangle':
      return { w: profile.width, d: profile.depth };
    case 'polygon':
      return { w: profile.diameter, d: profile.diameter };
    case 'slot':
      return { w: profile.length, d: profile.width };
    case 'path':
    case 'outline': {
      const xs = profile.points.map((p) => p.x);
      const ys = profile.points.map((p) => p.y);
      return {
        w: Math.max(1, Math.max(...xs) - Math.min(...xs)),
        d: Math.max(1, Math.max(...ys) - Math.min(...ys)),
      };
    }
  }
}

export interface PlacedPart {
  readonly node: AssemblyPartNode;
  /** Selection id: array copies of a node all select the same node. */
  readonly selectId: string;
  /** Unique render key per expanded instance. */
  readonly key: string;
  /** Anchor position in the store frame (mm). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotZDeg: number;
  /** z of this part's top face — the seat plane its children stack on. */
  readonly topZ: number;
  readonly parentId: string | null;
  readonly depth: number;
  /** Reflected twin across the assembly's mirror plane (render mirrored geometry). */
  readonly mirrored: boolean;
}

export function rotate2d(x: number, y: number, deg: number): { x: number; y: number } {
  if (deg === 0) return { x, y };
  const rad = deg * DEG;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/**
 * Flatten the attachment tree into world-placed instances, expanding arrays
 * and — when the base extent is known — each root-level `mirror: true`
 * subtree's reflected twin across the assembly's mirror plane through the
 * base center. Reflection flips handedness: child offsets mirror on the
 * reflected axis and rotations compose negated. Stops at
 * `MAX_ASSEMBLY_COPIES`: a build that an older version saved can hold more.
 */
export function resolvePlacedParts(
  structure: AssemblyStructure,
  baseExtent?: { w: number; d: number }
): PlacedPart[] {
  const placed: PlacedPart[] = [];
  const axis = structure.mirrorAxis;

  const walk = (
    nodes: readonly AssemblyPartNode[],
    origin: { x: number; y: number; rotZDeg: number; topZ: number },
    parentId: string | null,
    depth: number,
    keyPrefix: string,
    refl: { mx: 1 | -1; my: 1 | -1 }
  ): void => {
    const handed = refl.mx * refl.my;
    for (const node of nodes) {
      const copies = node.array ? node.array.count : 1;
      for (let i = 0; i < copies; i += 1) {
        if (placed.length >= MAX_ASSEMBLY_COPIES) return;
        const offX = node.transform.x + (node.array ? node.array.dx * i : 0);
        const offY = node.transform.y + (node.array ? node.array.dy * i : 0);
        const local = rotate2d(refl.mx * offX, refl.my * offY, origin.rotZDeg);
        const x = origin.x + local.x;
        const y = origin.y + local.y;
        const z = origin.topZ + node.transform.seatZ;
        const rotZDeg = origin.rotZDeg + handed * node.transform.rotZDeg;
        const topZ = z + partSeatHeight(node);
        const mirrored = handed === -1;
        const key = `${keyPrefix}${node.id}${i > 0 ? `#${i}` : ''}${mirrored ? '~m' : ''}`;
        placed.push({
          node,
          selectId: node.id,
          key,
          x,
          y,
          z,
          rotZDeg,
          topZ,
          parentId,
          depth,
          mirrored,
        });
        walk(node.children, { x, y, rotZDeg, topZ }, node.id, depth + 1, `${key}/`, refl);

        if (placed.length >= MAX_ASSEMBLY_COPIES) return;
        if (!mirrored && node.mirror && baseExtent && parentId === null) {
          const rx = axis === 'x' ? baseExtent.w - x : x;
          const ry = axis === 'y' ? baseExtent.d - y : y;
          const rrot = -rotZDeg;
          const rKey = `${keyPrefix}${node.id}${i > 0 ? `#${i}` : ''}~m`;
          placed.push({
            node,
            selectId: node.id,
            key: rKey,
            x: rx,
            y: ry,
            z,
            rotZDeg: rrot,
            topZ,
            parentId,
            depth,
            mirrored: true,
          });
          const childRefl: { mx: 1 | -1; my: 1 | -1 } =
            axis === 'x' ? { mx: -1, my: 1 } : { mx: 1, my: -1 };
          walk(
            node.children,
            { x: rx, y: ry, rotZDeg: rrot, topZ },
            node.id,
            depth + 1,
            `${rKey}/`,
            childRefl
          );
        }
      }
    }
  };

  walk(structure.parts, { x: 0, y: 0, rotZDeg: 0, topZ: 0 }, null, 1, '', { mx: 1, my: 1 });
  return placed;
}

function highestTop(nodes: readonly AssemblyPartNode[], seat: number): number {
  return nodes.reduce((max, node) => {
    const top = seat + node.transform.seatZ + partSeatHeight(node);
    const own = node.type === 'cutter' ? 0 : top;
    return Math.max(max, own, highestTop(node.children, top));
  }, 0);
}

/**
 * Exact standing height in mm, socket and floor included — what the layout's
 * drawer-ceiling check charges for a placed assembly (`assembledRiseMm`).
 */
export function assemblyRiseMm(
  structure: AssemblyStructure,
  socketAndFloorMm: number,
  baseExtent?: { w: number; d: number }
): number {
  const flat = highestTop(structure.parts, 0) + socketAndFloorMm;
  const wedge = structure.base.wedge;
  if (wedge === undefined || wedge.angleDeg <= 0 || baseExtent === undefined) return flat;
  // The wedge hinges at the low bottom edge: the high edge lifts by the
  // tilted extent, and the tallest part leans with the surface.
  const rad = (wedge.angleDeg * Math.PI) / 180;
  const extent =
    wedge.lowEdge === 'front' || wedge.lowEdge === 'back' ? baseExtent.d : baseExtent.w;
  // The socket never tilts: only the height above it rotates.
  const socketMm = Math.min(GRIDFINITY_SPEC.SOCKET_HEIGHT, socketAndFloorMm);
  return socketMm + (flat - socketMm) * Math.cos(rad) + extent * Math.sin(rad);
}

/**
 * Overall build height in Gridfinity height units (7mm), socket and floor
 * included — the framing/footprint number a library row reports.
 */
export function assemblyHeightUnits(
  structure: AssemblyStructure,
  heightUnitMm: number,
  socketAndFloorMm: number,
  baseExtent?: { w: number; d: number }
): number {
  return Math.max(
    1,
    Math.ceil(assemblyRiseMm(structure, socketAndFloorMm, baseExtent) / heightUnitMm)
  );
}

export function assemblyDesignHeight(
  envelope: Pick<ItemEnvelope, 'width' | 'depth' | 'gridUnitMm' | 'heightUnitMm'>,
  structure: AssemblyStructure
): number {
  return assemblyHeightUnits(
    structure,
    envelope.heightUnitMm,
    GRIDFINITY_SPEC.SOCKET_HEIGHT + structure.base.floorThickness,
    { w: envelope.width * envelope.gridUnitMm, d: envelope.depth * envelope.gridUnitMm }
  );
}

const OVERHANG_EPSILON_MM = 0.05;

/**
 * Per-side millimetres any part's body extends past the base plate, in the
 * design's own frame (front = min-y edge). Placement past the edge is legal
 * (the checker only advises), so the layout's print-bed math must see it —
 * this is the registry's `overhangMm` for an assembly. Undefined when every
 * part stays on the plate.
 */
export function assemblyOverhangMm(
  structure: AssemblyStructure,
  baseExtent: { w: number; d: number }
): { left: number; right: number; front: number; back: number } | undefined {
  let left = 0;
  let right = 0;
  let front = 0;
  let back = 0;
  for (const p of resolvePlacedParts(structure, baseExtent)) {
    if (p.node.type === 'cutter') continue;
    const half = partFootprint(p.node);
    const rad = (p.rotZDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfW = (cos * half.w + sin * half.d) / 2;
    const halfD = (sin * half.w + cos * half.d) / 2;
    left = Math.max(left, halfW - p.x);
    right = Math.max(right, p.x + halfW - baseExtent.w);
    front = Math.max(front, halfD - p.y);
    back = Math.max(back, p.y + halfD - baseExtent.d);
  }
  if (Math.max(left, right, front, back) <= OVERHANG_EPSILON_MM) return undefined;
  const clamp = (v: number): number => (v > OVERHANG_EPSILON_MM ? Math.round(v * 100) / 100 : 0);
  return { left: clamp(left), right: clamp(right), front: clamp(front), back: clamp(back) };
}
