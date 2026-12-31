/**
 * Mesh imprint subtraction — carves imported STL tools into the tessellated
 * bin as contoured pockets (true shadow-board imprints).
 *
 * Runs AFTER tessellation in the mesh domain via raw manifold-3d, because an
 * arbitrary triangle mesh can't enter the BREP boolean path. One code path
 * covers draft preview, exact preview, single-piece export, and split pieces
 * — they all end as indexed mesh arrays.
 *
 * The generation pipeline is synchronous, but module load + asset decode are
 * async, so callers await {@link prepareMeshImprints} in the (async) worker
 * handlers first; the pipeline stage then runs on the prepared cache.
 *
 * Face provenance: the bin's `faceGroups` tag ranges are encoded as Manifold
 * mesh runs (`reserveIDs`/`runOriginalID`), which survive the boolean, so
 * feature-color tags carry through and tool-carved faces are identifiable.
 */

import { LIP_HEIGHT, CUT_RIM_CLEARANCE } from './generatorConstants';
import { openSideChannelOutline } from '@/shared/utils/cutoutOpenSides';
import { solidFillOffsetMm } from '@/shared/utils/cutoutFill';
import type { OpenSideChannel } from '@/shared/utils/cutoutOpenSides';
import type { CrossSection, Manifold, ManifoldToplevel, Vec2, Vec3 } from 'manifold-3d';
import type { BinParams, Cutout, CutoutEntryProfile } from '@/shared/types/bin';
import { cutoutEntryProfile, entryEdgeStations } from '@/shared/utils/cutoutFit';
import { isSlideLid } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { slideLidPlanForParams } from '@/shared/utils/slideLidPlanForParams';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import {
  DILATION_DIRECTIONS,
  DILATION_SIMPLIFY_MM,
  OPENING_PROBE_MM,
  shoulderFillHeight,
} from '@/shared/generation/meshSection';
import type { BinDimensions } from './pipeline/types';

/** Facets on the cone each opening edge is swept with for the entry chamfer;
 *  the bevel's convex corners round with this many segments per turn. */
const CHAMFER_CONE_SEGMENTS = 16;

/**
 * Bands in a round entry edge around an imprint. Every band costs one hull per
 * opening edge, and imprint openings carry far more edges than a profile, so
 * this stays below the profile cutouts' count; the error is still under
 * 0.02mm at a 1mm round.
 */
const MESH_ROUND_ENTRY_SEGMENTS = 4;

/** The opening is simplified to this tolerance before the sweep (one hull per
 *  edge), doubling until the edge budget is met: a scanned rim carries
 *  thousands of edges that print identically. */
const OPENING_SIMPLIFY_MM = 0.05;

const MAX_CHAMFER_EDGES = 600;

/** Dilated tools kept per prepared asset, keyed by clearance. */
const MAX_DILATIONS_PER_TOOL = 4;

/** Tools extend this far above the solid surface so the cut never leaves a
 *  coplanar skin film at the opening. */
const TOP_OVERSHOOT_MM = 0.5;

export interface PreparedTool {
  /** null = asset failed to decode/build — imprint falls back to a flat
   *  outline-prism pocket for that cutout. */
  readonly manifold: Manifold | null;
  /** Lowest top-shoulder (mm) of the decoded mesh; the silhouette is filled
   *  flat above it. 0 when unavailable (flattens the whole pocket). */
  readonly topShoulder: number;
  /** Clearance-grown copies of `manifold`, keyed by quantized clearance. */
  readonly dilations: Map<string, Manifold>;
  readonly sweeps: Map<string, Manifold>;
}

export interface ImprintFrame {
  /** World X/Y of the interior bottom-left corner (cutout coordinate origin). */
  readonly originX: number;
  readonly originY: number;
  /** World Z of the solid fill surface the pocket sinks from. */
  readonly solidTopZ: number;
  /** Interior span and wall, for the open-side channels' outline. */
  readonly innerW: number;
  readonly innerD: number;
  readonly wallThickness: number;
  /** World Z an open-top channel is cut up to: above the rim, collar and lip. */
  readonly breachTopZ: number;
  /**
   * World Z a pocket's cutter stops at, under a sliding lid's channel. Imprints
   * subtract after the channel is fused, so a cutter rising past the fill near
   * a channel wall would take the shelf, retainer or lining with it.
   */
  readonly ceilingZ?: number;
}

export interface Bounds2D {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export function frameFromDimensions(
  params: BinParams,
  dims: Pick<
    BinDimensions,
    | 'innerW'
    | 'innerD'
    | 'wallHeight'
    | 'innerOffsetX'
    | 'innerOffsetY'
    | 'baseOffsetZ'
    | 'wallTopZ'
  >
): ImprintFrame {
  const solidTopZ = dims.baseOffsetZ + dims.wallHeight - solidFillOffsetMm(params);
  return {
    originX: -dims.innerW / 2 + dims.innerOffsetX,
    originY: -dims.innerD / 2 + dims.innerOffsetY,
    solidTopZ,
    ceilingZ: slideChannelCeilingZ(params, dims.wallTopZ, solidTopZ),
    innerW: dims.innerW,
    innerD: dims.innerD,
    wallThickness: params.wallThickness,
    breachTopZ:
      dims.baseOffsetZ +
      dims.wallHeight +
      (params.extraWallHeightMm ?? 0) +
      LIP_HEIGHT +
      CUT_RIM_CLEARANCE,
  };
}

/** Least a capped cutter still rises past the fill, so the pocket stays open. */
const CEILING_MIN_RISE_MM = 0.05;

function slideChannelCeilingZ(
  params: BinParams,
  wallTopZ: number,
  solidTopZ: number
): number | undefined {
  if (!isSlideLid(params.lid) || !shouldGenerateLid(params)) return undefined;
  const { geometry } = slideLidPlanForParams(params);
  if (!geometry) return undefined;
  // Canonical z, 0 at the plate's top: the bars' sections, and the lining's
  // chamfer back to the wall.
  const barBottom = Math.min(
    ...[...geometry.bars, ...geometry.entryBars].flatMap((bar) => bar.section.map(([, z]) => z))
  );
  const lining = geometry.wallLining;
  const liningBottom = lining
    ? lining.zMin - (lining.channelInsetMm - lining.cavityInsetMm)
    : Infinity;
  const plateTopZ = wallTopZ - geometry.plateTopBelowWallTopMm;
  return Math.max(plateTopZ + Math.min(barBottom, liningBottom), solidTopZ + CEILING_MIN_RISE_MM);
}

/**
 * The open-side channel of a mesh imprint, in the mesh domain: the shared
 * outline the BREP channels are cut from, extruded from the pocket floor up
 * to the fill surface for a tunnel or through the rim and lip for an
 * open-top channel. Unioned into the imprint's tool so it carries the same
 * colour tag and subtracts in the same pass.
 */
export function buildChannelTool(
  module: ManifoldToplevel,
  ch: OpenSideChannel,
  frame: ImprintFrame
): Manifold | null {
  const cutDepth = Math.min(Math.max(0, ch.cutDepth), frame.solidTopZ);
  if (cutDepth <= 0) return null;
  const zBottom = frame.solidTopZ - cutDepth;
  const top = ch.tunnel ? frame.solidTopZ : frame.breachTopZ;
  if (top <= zBottom) return null;
  const outline = openSideChannelOutline(ch, frame).map(([x, y]): [number, number] => [
    frame.originX + x,
    frame.originY + y,
  ]);
  const section = new module.CrossSection([outline], 'Positive');
  try {
    const prism = module.Manifold.extrude(section, top - zBottom);
    const placed = prism.translate([0, 0, zBottom]);
    prism.delete();
    return placed;
  } finally {
    section.delete();
  }
}

/** Plan bounds of a channel outline, for the split-piece clip test. */
export function channelBounds(ch: OpenSideChannel, frame: ImprintFrame): Bounds2D {
  const pts = openSideChannelOutline(ch, frame);
  return {
    minX: frame.originX + Math.min(...pts.map(([x]) => x)),
    maxX: frame.originX + Math.max(...pts.map(([x]) => x)),
    minY: frame.originY + Math.min(...pts.map(([, y]) => y)),
    maxY: frame.originY + Math.max(...pts.map(([, y]) => y)),
  };
}

/** Conservative world-space footprint of one placed instance (any rotation). */
export function instanceBounds(cutout: Cutout, frame: ImprintFrame): Bounds2D {
  const cx = frame.originX + cutout.x + cutout.width / 2;
  const cy = frame.originY + cutout.y + cutout.depth / 2;
  const halfDiag =
    Math.hypot(cutout.width, cutout.depth) / 2 +
    (cutout.clearance ?? 0) +
    (cutout.chamferWidth ?? 0) +
    5;
  return { minX: cx - halfDiag, minY: cy - halfDiag, maxX: cx + halfDiag, maxY: cy + halfDiag };
}

export function boundsOverlap(a: Bounds2D, b: Bounds2D): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/** The parts of a mesh asset a tool is built from. */
type ToolSilhouette = Pick<MeshAsset, 'sizeMm' | 'outlines'>;

function outlinesToPolygons(asset: ToolSilhouette): Vec2[][] {
  return asset.outlines.map((ring) => ring.map((p): Vec2 => [p.x, p.y]));
}

/**
 * The tool grown by `clearance` on every side but its floor: the union of the
 * tool with 26 translated copies (a discrete ball), trimmed at z=0 so the
 * pocket floor stays where the cut depth put it and the tool still rests on
 * it. A silhouette skirt only ever reached vertical walls; a curved or sloped
 * flank got no slack and a detached slit around the outline instead. Cached
 * per prepared asset: the union costs ~0.4s for a 1.5k-triangle tool and every
 * instance of the cutout shares it.
 */
function dilatedTool(
  module: ManifoldToplevel,
  prepared: PreparedTool,
  tool: Manifold,
  clearance: number
): Manifold {
  const key = clearance.toFixed(3);
  const cached = prepared.dilations.get(key);
  if (cached) return cached;

  const coarse = tool.simplify(Math.min(DILATION_SIMPLIFY_MM, clearance / 4));
  const copies = DILATION_DIRECTIONS.map(([x, y, z]) =>
    coarse.translate([x * clearance, y * clearance, z * clearance])
  );
  const grown = module.Manifold.union([tool, ...copies]);
  const trimmed = grown.trimByPlane([0, 0, 1], 0);
  grown.delete();
  for (const copy of copies) copy.delete();
  coarse.delete();

  if (prepared.dilations.size >= MAX_DILATIONS_PER_TOOL) {
    const oldest = prepared.dilations.keys().next().value;
    if (oldest !== undefined) {
      prepared.dilations.get(oldest)?.delete();
      prepared.dilations.delete(oldest);
    }
  }
  prepared.dilations.set(key, trimmed);
  return trimmed;
}

function upwardSweep(
  module: ManifoldToplevel,
  prepared: PreparedTool,
  tool: Manifold,
  clearance: number,
  top: number
): Manifold {
  const key = `${clearance.toFixed(3)}:${top.toFixed(3)}`;
  const cached = prepared.sweeps.get(key);
  if (cached) return cached;

  const { vertProperties: v, triVerts, numProp } = tool.getMesh();
  const prisms: Manifold[] = [];
  for (let t = 0; t < triVerts.length; t += 3) {
    const a = triVerts[t] * numProp;
    const b = triVerts[t + 1] * numProp;
    const c = triVerts[t + 2] * numProp;
    const facing = (v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[b + 1] - v[a + 1]) * (v[c] - v[a]);
    if (facing >= 0) continue;
    prisms.push(
      module.Manifold.hull([
        [v[a], v[a + 1], v[a + 2]],
        [v[b], v[b + 1], v[b + 2]],
        [v[c], v[c + 1], v[c + 2]],
        [v[a], v[a + 1], top],
        [v[b], v[b + 1], top],
        [v[c], v[c + 1], top],
      ])
    );
  }
  const swept = module.Manifold.union([tool, ...prisms]);
  for (const prism of prisms) prism.delete();

  if (prepared.sweeps.size >= MAX_DILATIONS_PER_TOOL) {
    const oldest = prepared.sweeps.keys().next().value;
    if (oldest !== undefined) {
      prepared.sweeps.get(oldest)?.delete();
      prepared.sweeps.delete(oldest);
    }
  }
  prepared.sweeps.set(key, swept);
  return swept;
}

/**
 * An entry edge from `opening` (the pocket section at z=0) out to its offset by
 * `bevel` at z=bevel, plus the overshoot above it: the interior extruded, each
 * opening edge swept band by band between the edge's stations (see
 * `entryEdgeStations`), and the rim prism on top. A band is the hull of the
 * edge's two endpoints ringed at the band's lower and upper offsets, which is
 * the edge's Minkowski sum with a cone frustum; a chamfer is one band, and a
 * round is a stack of them, since a hull of the whole curved edge would fill
 * in its hollow. Concave corners come out sharp, where neighbouring sweeps
 * overlap. Returned detached from its inputs; the caller owns it.
 */
function buildEntrySweep(
  module: ManifoldToplevel,
  opening: CrossSection,
  bevel: number,
  profile: CutoutEntryProfile
): Manifold {
  const unit: Vec2[] = [];
  for (let k = 0; k < CHAMFER_CONE_SEGMENTS; k++) {
    const angle = (2 * Math.PI * k) / CHAMFER_CONE_SEGMENTS;
    unit.push([Math.cos(angle), Math.sin(angle)]);
  }
  const stations = entryEdgeStations(profile, MESH_ROUND_ENTRY_SEGMENTS);
  const ringed = (x: number, y: number, grow: number, z: number): Vec3[] =>
    grow <= 0 ? [[x, y, z]] : unit.map(([ux, uy]): Vec3 => [x + ux * grow, y + uy * grow, z]);
  const pieces: Manifold[] = [module.Manifold.extrude(opening, bevel + TOP_OVERSHOOT_MM)];
  for (const ring of opening.toPolygons()) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      for (let k = 0; k + 1 < stations.length; k++) {
        const points: Vec3[] = [];
        for (const { grow, rise } of [stations[k], stations[k + 1]]) {
          points.push(
            ...ringed(ax, ay, grow * bevel, rise * bevel),
            ...ringed(bx, by, grow * bevel, rise * bevel)
          );
        }
        pieces.push(module.Manifold.hull(points));
      }
    }
  }
  const rim = opening.offset(bevel, 'Round');
  const rimPrism = module.Manifold.extrude(rim, TOP_OVERSHOOT_MM);
  pieces.push(rimPrism.translate([0, 0, bevel]));
  rimPrism.delete();
  rim.delete();
  const sweep = module.Manifold.union(pieces);
  const detached = sweep.translate([0, 0, 0]);
  sweep.delete();
  for (const piece of pieces) piece.delete();
  return detached;
}

const edgeCount = (section: CrossSection): number =>
  section.toPolygons().reduce((count, ring) => count + ring.length, 0);

/**
 * Build the full subtract tool for one placed cutout instance in world space:
 * the tool (grown by the clearance) with the silhouette filled flat above its
 * lowest top-shoulder, and the entry chamfer swept around the opening the
 * pocket actually has at the surface. Falls back to a flat outline-prism
 * pocket when the asset's manifold failed to build.
 *
 * Filling above the shoulder keeps the underside/lower relief the user can
 * actually nest onto while flattening only the trapped upper recesses — cheap
 * (one union, like a plain prism) and free of the floating islands a raw
 * contour subtract would leave. To imprint a distinctive face, orient it down.
 */
export function buildInstanceTool(
  module: ManifoldToplevel,
  prepared: PreparedTool | undefined,
  asset: ToolSilhouette,
  cutout: Cutout,
  frame: ImprintFrame
): Manifold | null {
  const clearance = Math.max(0, cutout.clearance ?? 0);
  const cutDepth = Math.min(Math.max(0, cutout.cutDepth), frame.solidTopZ);
  if (cutDepth <= 0) return null;
  const chamfer = Math.min(Math.max(0, cutout.chamferWidth ?? 0), cutDepth);

  const cx = asset.sizeMm.x / 2;
  const cy = asset.sizeMm.y / 2;
  const worldX = frame.originX + cutout.x + cutout.width / 2;
  const worldY = frame.originY + cutout.y + cutout.depth / 2;
  const zBottom = frame.solidTopZ - cutDepth;

  const scratch: Manifold[] = [];
  const crossSections: CrossSection[] = [];
  const track = (m: Manifold): Manifold => {
    scratch.push(m);
    return m;
  };
  const section = (s: CrossSection): CrossSection => {
    crossSections.push(s);
    return s;
  };

  try {
    const placeLocal = (local: Manifold): Manifold => {
      // Asset-local frame: footprint spans [0..sizeX]×[0..sizeY], z=0 at the
      // pocket bottom. Rotate about the footprint center, then move to the
      // instance's world position. `Cutout.rotation` is clockwise-positive and
      // Manifold's Z rotation is CCW, so the tool takes the negated angle —
      // the same convention as the BREP tools' `rotate(shape, -rotation)` and
      // `MeshFootprintMesh`'s `-rotation` render.
      const centered = track(local.translate([-cx, -cy, 0]));
      const rotated = track(centered.rotate([0, 0, -cutout.rotation]));
      return track(rotated.translate([worldX, worldY, zBottom]));
    };

    const silhouette = section(new module.CrossSection(outlinesToPolygons(asset), 'Positive'));
    const opening = clearance > 0 ? section(silhouette.offset(clearance, 'Round')) : silhouette;

    const tool = prepared?.manifold ?? null;
    let pocket: Manifold;
    if (tool && prepared) {
      const grownTool = clearance > 0 ? dilatedTool(module, prepared, tool, clearance) : tool;
      // Growing lifts the shoulders by the clearance too. Fill the silhouette
      // from just below the lowest top-shoulder up past the opening: recesses
      // above it become flat opening (no roofs, no stranded bosses) while the
      // relief below survives. The cap reaches the surface even when the
      // pocket is deeper than the tool is tall, so a buried tool never roofs.
      const sizeZ = asset.sizeMm.z + clearance;
      const fillFrom = shoulderFillHeight(prepared.topShoulder, asset.sizeMm.z, clearance);
      const capTop = Math.max(sizeZ, cutDepth) + TOP_OVERSHOOT_MM;
      const cap = track(module.Manifold.extrude(opening, capTop - fillFrom));
      const filled = track(cap.translate([0, 0, fillFrom]));
      const swept = upwardSweep(module, prepared, grownTool, clearance, capTop);
      pocket = track(module.Manifold.union([swept, filled]));
    } else {
      // Fallback: the asset's manifold failed to build — flat outline-prism
      // pocket (no relief available to preserve).
      pocket = track(module.Manifold.extrude(opening, cutDepth + TOP_OVERSHOOT_MM));
    }
    const parts: Manifold[] = [placeLocal(pocket)];

    if (chamfer > 0) {
      // The bevel follows the opening the pocket really has at the surface. A
      // tool cut shallower than its widest section opens narrower than its
      // silhouette, and rings of the silhouette floated in solid there.
      const rim = section(pocket.slice(cutDepth - OPENING_PROBE_MM));
      let epsilon = OPENING_SIMPLIFY_MM;
      let simplified = section(rim.simplify(epsilon));
      while (edgeCount(simplified) > MAX_CHAMFER_EDGES && epsilon < 1) {
        epsilon *= 2;
        simplified = section(rim.simplify(epsilon));
      }
      if (edgeCount(simplified) > 0) {
        const sweep = track(
          buildEntrySweep(module, simplified, chamfer, cutoutEntryProfile(cutout))
        );
        parts.push(placeLocal(track(sweep.translate([0, 0, cutDepth - chamfer]))));
      }
    }

    const union = parts.length === 1 ? parts[0] : track(module.Manifold.union(parts));
    // Keeps z <= ceiling. The trim is a new manifold, so it is already detached
    // from scratch disposal.
    if (frame.ceilingZ !== undefined) return union.trimByPlane([0, 0, -1], -frame.ceilingZ);
    // Detach the result from scratch disposal.
    return union.translate([0, 0, 0]);
  } finally {
    for (const cs of crossSections) cs.delete();
    for (const m of scratch) m.delete();
  }
}
