/**
 * Seat a generated lid on its generated bin and measure where they collide.
 *
 * The bin and its lid are separate solids, so nothing about either mesh says
 * they interpenetrate: both are watertight, both have plausible triangle
 * counts, and every bounding-box assertion passes while the lid physically
 * cannot seat (CLAUDE.md gotcha #10). Mating the two and probing inside the
 * assembly is the only way to see it, and the seating math is subtle enough
 * (lid-local anchor, overhang-shifted rails, preview-only nudges) that a second
 * copy would be a second chance to get it wrong.
 */

import { boundingBox, columnCrossings, verticalSolidSpans } from './meshAssertions';
import { LIP_HEIGHT } from '../generatorConstants';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import {
  lidAnchorZ,
  resolveLidCavityExtraMm,
  resolveLidMateRelief,
  LID_FIT_CLEARANCE,
  LID_CORNER_RADIUS,
  LID_CLICK_RAIL_INNER,
  LID_CLICK_RAIL_BAND_BELOW_WALL_TOP,
} from '@/shared/types/bin';
import {
  retentionBossRadius,
  retentionMagnetInset,
  retentionMagnetPositions,
} from '../retentionMagnetGeometry';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

/**
 * Z shift that puts the lid at its NOMINAL anchor — `anchorZ` on the lip top.
 *
 * Not where a lid with plug relief physically rests: see
 * {@link lidSeatedZOffset}, which is the datum for anything asking about
 * contact. This one stays the layout datum both parts are built against, and is
 * the right frame for "does anything stand in the lid's way on the way down".
 *
 * `lidAnchorZ` is where the bin's lip top lands in lid-local Z, so the offset
 * is the bin's real lip top minus that. `PREVIEW_Z_OFFSET` is deliberately
 * absent — that is a preview-only group nudge, and including it would open a
 * 0.1mm gap that hides exactly the interference being measured.
 *
 * Stated from the params rather than read off `deriveDimensions`, so it stays
 * an independent opinion about where the rim is: the seat plane is exactly what
 * these probes exist to check. Covers a socketed, flat or collared bin — a tray
 * bottom's skirt raises the rim further and is not modelled here.
 */
export function lidZOffset(p: BinParams): number {
  return binLipTopZ(p) - lidAnchorZ(p.heightUnitMm, LID_FIT_CLEARANCE, resolveLidCavityExtraMm(p));
}

/**
 * Z shift that puts the lid where it actually RESTS on the bin.
 *
 * The plug clears the lip by `mateRelief` measured perpendicular to every face,
 * so a lid with relief does not sit at `anchorZ`: it drops until its two 45
 * degree faces — the big taper and the rail's root flare, which are parallel
 * and equally offset — bear on the lip. That drop is `mateRelief * sqrt(2)`.
 *
 * Anything measuring a physical fit wants this: the magnet seat gap, the catch's
 * engagement, how much play the lid has. Measured at {@link lidZOffset} instead,
 * each reads `mateRelief * sqrt(2)` off, and always in the flattering direction
 * for the magnets and the unflattering one for the catch.
 *
 * The two coincide exactly on a friction lid, which has no relief to settle
 * into.
 */
export function lidSeatedZOffset(p: BinParams): number {
  return lidZOffset(p) - resolveLidMateRelief(p) * Math.SQRT2;
}

/** Z of the bin's lip top in world coords. The plane a seated lid registers on. */
export function binLipTopZ(p: BinParams): number {
  const wallTop = p.height * p.heightUnitMm + Math.max(0, p.extraWallHeightMm ?? 0);
  return wallTop + LIP_HEIGHT;
}

/** Total mm of bin and lid material sharing the same Z at this column. */
export function interferenceAt(
  bin: MeshData,
  lid: MeshData,
  x: number,
  y: number,
  dz: number
): number {
  const binSpans = verticalSolidSpans(bin, x, y);
  const lidSpans = verticalSolidSpans(lid, x, y).map(([lo, hi]) => [lo + dz, hi + dz] as const);
  let total = 0;
  for (const [a0, a1] of binSpans) {
    for (const [b0, b1] of lidSpans) {
      total += Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
    }
  }
  return total;
}

/** One mated pair: a bin, its lid, and the offset that seats them. */
export interface SeatedPair {
  readonly bin: MeshData;
  readonly lid: MeshData;
  readonly dz: number;
}

/**
 * Distance from the lid's outer face to a click rail's spine.
 *
 * `railPlacementsForRectangle` insets every rail by `lidCornerR`, which
 * `resolveLidInputs` derives as `LID_CORNER_RADIUS - LID_FIT_CLEARANCE`. Aim a
 * probe at `LID_CORNER_RADIUS` instead and it lands on the cavity wall, where
 * it reads clean whatever the rail is doing.
 */
const RAIL_SPINE_INSET = LID_CORNER_RADIUS - LID_FIT_CLEARANCE;

/**
 * Every probe position {@link worstRailInterference} visits, for a given lid.
 *
 * A fixed discrete set derived from the lid's own bounds, which is what lets
 * two lids of the same footprint be compared position by position.
 */
function railProbePositions(lid: MeshData): Array<readonly [number, number]> {
  const bb = boundingBox(lid.vertices);
  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;
  const spineX = (bb.maxX - bb.minX) / 2 - RAIL_SPINE_INSET;
  const spineY = (bb.maxY - bb.minY) / 2 - RAIL_SPINE_INSET;
  const out: Array<readonly [number, number]> = [];
  for (const off of RAIL_PROBE_OFFSETS) {
    for (let y = cy - spineY; y <= cy + spineY; y += 1) {
      out.push([cx + spineX + off, y], [cx - spineX - off, y]);
    }
    for (let x = cx - spineX; x <= cx + spineX; x += 1) {
      out.push([x, cy + spineY + off], [x, cy - spineY - off]);
    }
  }
  return out;
}

/**
 * Worst EXTRA rail interference `probe` has over `reference`, position by
 * position.
 *
 * {@link worstRailInterference} is not zero on a good bin: its outer offsets
 * sample the nub sitting in the void under the lip, which the column metric
 * cannot tell from solid — see {@link RAIL_ENGAGEMENT_CEILING} for why that is
 * an artifact rather than contact. The floor varies with the footprint, which
 * is why an absolute threshold cannot serve a matrix that varies it.
 *
 * Only sound where the feature leaves rail PLACEMENT alone. A feature that
 * notches rails changes which positions carry one, and the difference then
 * reads as interference with nothing colliding; those suites compare against
 * the ceiling instead.
 *
 * Comparing the two maxima would hide a small real clash behind a larger floor,
 * so this walks matching positions instead. Sound here in a way the same trick
 * is NOT for the whole-footprint sweep: these positions are a fixed discrete
 * set from the lid bounds, identical for both lids, rather than a grid laid
 * over a continuous field.
 *
 * A feature that REMOVES a rail scores negative and passes, correctly — no
 * rail, nothing to collide with.
 */
export function worstRailInterferenceDelta(probe: SeatedPair, reference: SeatedPair): number {
  const a = railProbePositions(probe.lid);
  const b = railProbePositions(reference.lid);
  if (a.length !== b.length) {
    throw new Error(`rail delta needs a shared footprint: ${a.length} vs ${b.length} positions`);
  }
  let worst = -Infinity;
  for (let i = 0; i < a.length; i++) {
    const [px, py] = a[i];
    const [rx, ry] = b[i];
    worst = Math.max(
      worst,
      interferenceAt(probe.bin, probe.lid, px, py, probe.dz) -
        interferenceAt(reference.bin, reference.lid, rx, ry, reference.dz)
    );
  }
  return worst;
}

/**
 * Highest {@link worstRailInterference} a correctly seating bin reads.
 *
 * A clean bin does not read zero, and since the rail was reshaped to hook the
 * lip properly the REASON has changed — read this before treating the figure as
 * an engagement depth. The nub now sits in the lip's undercut, in the VOID
 * beneath the overhang, and a column through that void crosses the bin's
 * surface an odd number of times; {@link verticalSolidSpans} then pairs the
 * void up as solid and scores the nub as shared material. It is an artifact of
 * the column metric, not contact: {@link railKeepoutIntrusionMm} reads 0.00 on
 * every bin below, and a parity-free sweep of the nub's band puts the gap to
 * the lip's underside by the plug's own clearance along every rail's
 * full run.
 *
 * So this is a CEILING for clearance assertions (`< CEILING + tolerance`) and
 * nothing else. It is not how well the lid holds — for that, ask whether the
 * lid is trapped, by seating it and lifting it, as
 * `lidClickRailSeating.scenario.test.ts` does. And it is not a floor either:
 * what a clean bin reads varies with the configuration (0.30mm plain, 0.45mm
 * once dividers meet the side walls, 1.70mm under asymmetric overhang), which
 * is why {@link RAIL_ENGAGEMENT_FLOOR} is a separate number and why only the
 * plain-bin suites may pin one from both sides.
 *
 * `railEngagement.kernel.test.ts` pins the figure and checks it stands on all
 * four walls, which is what separates the rail's own profile from a clash.
 *
 * Do NOT restate these as a delta against the same bin with the feature off.
 * Notching is what those suites exercise, and it splits one rail into several,
 * so the bin under test carries rail at positions an unsegmented reference does
 * not and the difference reads as interference with nothing colliding.
 */
export const RAIL_ENGAGEMENT_CEILING = 1.7;

/**
 * What {@link worstRailInterference} reads on a PLAIN correctly seating bin —
 * the nub's own 0.30mm height, scored through the mis-paired column described
 * on {@link RAIL_ENGAGEMENT_CEILING}.
 *
 * Separate from the ceiling because the two are different quantities now: the
 * ceiling has to cover the worst clean configuration, this is what an
 * unobstructed bin actually reads, and only a suite whose bin has neither
 * dividers on the side walls nor overhang may pin it from both sides.
 */
export const RAIL_ENGAGEMENT_FLOOR = 0.3;

/**
 * What a scoop's lip filler or a relieved bin's perimeter tongue ADDS to a rail
 * column, over the same bin without it.
 *
 * Both are material standing in the void under the lip with its inner face on
 * the lip line — the same void the rail's nub hooks into — so a rail-bearing
 * wall reads its nub's full 0.30mm height against them, and a wall with no rail
 * reads nothing. Quantised for that reason: a case reads this or it reads
 * clean, never a value between, which is what makes it one finding rather than
 * a spread the tolerance happens to cover.
 *
 * It was 0.60mm before the rail was reshaped to hook the lip properly. The old
 * profile's body ran deeper through the same void, so it overlapped the filler
 * by more; the nub is the shallower of the two. Whatever a scoop costs the snap
 * on the wall it is cut into, it costs less than it used to.
 *
 * On the lip line by construction, not by measurement: a ramp with a lip
 * filler stands `LIP_TAPER_WIDTH - wallThickness` off the cavity face
 * (`resolveScoopLipOffset`), and
 * `lidKeepoutRing` puts its outer boundary on the same plane from the other
 * side. Both resolve to `LIP_TAPER_WIDTH` from the bin's outer face — outboard
 * of the plane {@link railKeepoutIntrusionMm} polices, which is why that reads
 * 0.00 on these same cases.
 */
export const RAIL_FLUSH_FILL_MM = 0.3;

/**
 * The same reading on a ONE-CELL-WIDE footprint: `mateRelief * sqrt(2)`.
 *
 * A 1x2's rails are short enough that the fixed probe set lands on the root
 * flare rather than on the nub, and the flare's overlap with the filler is the
 * settle instead of the nub's own height. A property of the footprint, like the
 * 0.60mm a 1x1 reads on {@link worstRailInterference} — not of the feature, so
 * the matrix accepts either value and still refuses anything between them.
 */
export const RAIL_FLUSH_FILL_NARROW_MM = 0.212;

/**
 * Worst interference anywhere along the four rail lines.
 *
 * Sweeps a small band of X/Y offsets around each rail's spine rather than the
 * spine alone: the rail profile is 2.65mm wide and the features it clashes with
 * (a label shelf, a scoop's lip fill) are thin, so a single-column probe can
 * slip between them and report clean.
 */
/** Offsets from a rail's spine the sweep visits; shared with the paired form. */
const RAIL_PROBE_OFFSETS = [-0.6, -0.2, 0, 0.6, 1.4] as const;

export function worstRailInterference(bin: MeshData, lid: MeshData, dz: number): number {
  // Probe positions come from the LID's own bounds rather than a re-derivation
  // of its width: overhang both widens and shifts the lid, and an arithmetic
  // slip there would move every probe off the rails and quietly report clean.
  const bb = boundingBox(lid.vertices);
  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;
  const spineX = (bb.maxX - bb.minX) / 2 - RAIL_SPINE_INSET;
  const spineY = (bb.maxY - bb.minY) / 2 - RAIL_SPINE_INSET;

  let worst = 0;
  for (const off of RAIL_PROBE_OFFSETS) {
    // Left and right rails: sweep along Y at the rail's X.
    for (let y = cy - spineY; y <= cy + spineY; y += 1) {
      for (const sx of [cx + spineX + off, cx - spineX - off]) {
        worst = Math.max(worst, interferenceAt(bin, lid, sx, y, dz));
      }
    }
    // Front and back rails: sweep along X at the rail's Y.
    for (let x = cx - spineX; x <= cx + spineX; x += 1) {
      for (const sy of [cy + spineY + off, cy - spineY - off]) {
        worst = Math.max(worst, interferenceAt(bin, lid, x, sy, dz));
      }
    }
  }
  return worst;
}

/**
 * How far in from the bin's outer face the stacking lip's inner face sits.
 *
 * The plane every rail has ALREADY been forced past by the time it is seated,
 * which is what makes it the datum for {@link railKeepoutIntrusionMm} rather
 * than the wall face: the lip juts this far in, and a rail that could not
 * deflect to clear it would never have got down there at all.
 */
const LIP_INNER_FACE = GRIDFINITY_SPEC.LIP_SMALL_TAPER + GRIDFINITY_SPEC.LIP_BIG_TAPER;

/** Radial sweep rates: fine where flush-vs-proud is decided, coarse past it. */
const NEAR_LIP_SPAN = 0.5;
const NEAR_LIP_STEP = 0.05;
const DEEP_STEP = 0.25;

/**
 * How far inside the lid's rail spine a column has to sit to read the rail
 * itself, and how far below the seat plane the surface it finds must be.
 *
 * The lid's lowest surface at that column is the rail's underside, ~7.5mm below
 * the seat plane; with no rail on that wall the same column sees only the floor
 * plate, ~1mm ABOVE it. {@link RAIL_PRESENT_BELOW} splits the two with 2mm to
 * spare, which is what lets both sweeps here ask "is there rail here" of the
 * mesh rather than of a re-derived rail plan.
 */
const RAIL_PROBE_INBOARD = 0.35;
const RAIL_PRESENT_BELOW = 5.5;

/**
 * How far in from each end of a wall a sweep starts, measured from the lid's
 * outer face.
 *
 * Not tidiness: a PERPENDICULAR wall's rail occupies the band 1.9mm to 4.55mm
 * from the lid's outer face along this axis (`lidCornerR`, less
 * `LID_CLICK_RAIL_OUT` outward and plus `LID_CLICK_RAIL_INNER` inboard), and a
 * column landing in it reads that rail while checking THIS wall's lip. Sweeping
 * from 5.5mm clears it by ~1mm, and clears the corner ARC by the same margin.
 * That second clearance is what a probe measuring depth along an axis needs,
 * since the wall's inward normal stops being that axis at an arc. The cost is
 * the first 1.75mm of
 * each rail's own run, where `computeCutoutCenter` holds a cutout a
 * `wallThickness` clear of the corner anyway.
 */
const CORNER_SKIP = RAIL_SPINE_INSET - LID_CLICK_RAIL_INNER + 0.95;

/** Is the lid carrying rail at this column? Shared with {@link ungrippedRailMm}. */
function railPresentAt(lid: MeshData, x: number, y: number, dz: number, lipTop: number): boolean {
  const lowest = columnCrossings(lid, x, y).at(0);
  return lowest !== undefined && lowest + dz < lipTop - RAIL_PRESENT_BELOW;
}

/**
 * How far past the lip's inner face bin material reaches inside the seated
 * rail's band, wherever the lid actually carries a rail (mm).
 *
 * The question {@link worstRailInterference} cannot answer, for the reasons on
 * {@link RAIL_ENGAGEMENT_CEILING}. Radially, a lid paired with the wrong bin
 * separates from a correctly paired one again, which a column no longer does.
 *
 * Zero is the whole assertion, and it is exactly the volume `lidKeepoutRing`
 * describes, read off the built solid rather than restated from the arithmetic
 * that cut it. That is the only form of the claim that can fail.
 *
 * Two bounds keep it honest:
 *
 *  - Only where the LID has rail. An unrelieved bin's dividers fill this band
 *    and are supposed to: the rail is notched away around them, so nothing is
 *    in anything's path. Without the gate every notched bin reads as a defect.
 *  - Only the straight run, {@link CORNER_SKIP} in from each end. The sweep
 *    measures depth along an axis, and at a corner arc the wall's inward normal
 *    is not that axis, so the lip itself reads as though it juts further.
 *
 * Reads the topmost crossing, never {@link verticalSolidSpans}, for the reason
 * {@link ungrippedRailMm} does: a column over a base foot picks up the preview
 * path's coincident socket seam, and pairing that into spans reports the whole
 * cavity as solid, which here would read a clean bin as the worst possible
 * intrusion. Sound as the direct question too, because outboard of the ring
 * there is nothing above the band for the topmost surface to be: anything up
 * there IS the obstruction.
 */
export function railKeepoutIntrusionMm(
  bin: MeshData,
  lid: MeshData,
  p: BinParams,
  dz: number,
  step = 1
): number {
  const lipTop = binLipTopZ(p);
  const bandLo = lipTop - LIP_HEIGHT - LID_CLICK_RAIL_BAND_BELOW_WALL_TOP;
  const binBB = boundingBox(bin.vertices);
  const lidBB = boundingBox(lid.vertices);
  const railInner = RAIL_SPINE_INSET - LID_CLICK_RAIL_INNER;

  const depths: number[] = [];
  for (
    let u = LIP_INNER_FACE + NEAR_LIP_STEP;
    u <= LIP_INNER_FACE + NEAR_LIP_SPAN;
    u += NEAR_LIP_STEP
  ) {
    depths.push(u);
  }
  for (let u = LIP_INNER_FACE + NEAR_LIP_SPAN + DEEP_STEP; u <= railInner; u += DEEP_STEP) {
    depths.push(u);
  }

  let worst = 0;
  // Both parts move together under overhang, so the along-wall coordinate
  // addresses the same place on each; the cross-axis lines come from each
  // part's own bounds, which keeps each probe on its own feature.
  const sweep = (alongX: boolean, far: boolean): void => {
    const lo = alongX ? lidBB.minX : lidBB.minY;
    const hi = alongX ? lidBB.maxX : lidBB.maxY;
    const sign = far ? -1 : 1;
    const railCross =
      (far ? (alongX ? lidBB.maxY : lidBB.maxX) : alongX ? lidBB.minY : lidBB.minX) +
      sign * (RAIL_SPINE_INSET + RAIL_PROBE_INBOARD);
    const binFace = far ? (alongX ? binBB.maxY : binBB.maxX) : alongX ? binBB.minY : binBB.minX;
    for (let s = lo + CORNER_SKIP; s <= hi - CORNER_SKIP; s += step) {
      if (!railPresentAt(lid, alongX ? s : railCross, alongX ? railCross : s, dz, lipTop)) continue;
      for (const u of depths) {
        const cross = binFace + sign * u;
        // 0.01mm above the band's floor, not level with it: a feature trimmed
        // to exactly the ring's own bottom is outside the band, not in it.
        const top = columnCrossings(bin, alongX ? s : cross, alongX ? cross : s).at(-1);
        if (top !== undefined && top > bandLo + 0.01) worst = Math.max(worst, u - LIP_INNER_FACE);
      }
    }
  };
  sweep(true, true);
  sweep(true, false);
  sweep(false, true);
  sweep(false, false);
  return worst;
}

/**
 * Worst interference (mm) anywhere under the seated lid.
 *
 * Deliberately unaimed, unlike {@link worstRailInterference} and
 * {@link magnetSeatGap}: both of those probe a place someone already suspected,
 * and was 2.8mm of solid-on-solid overlap in a place nobody had — the
 * magnet pad's outboard half, where it welds into the wall under the skirt.
 * Aimed probes measured the magnet faces meeting perfectly while the lid could
 * not physically close.
 *
 * Sweeps the lid's own bounds (overhang shifts them) on a `step` grid. 1mm
 * cannot slip past a real clash: the narrowest feature either part has down
 * here is the 1.85mm mating wall, and anything it fouls spans a pad's whole
 * ~10mm reach. Span intersection, not outermost crossings — on a column
 * through the lip ring the bin's top face is legitimately above the lid's
 * lowest, since the cavity swallows the lip.
 */
export function worstSeatInterference(
  bin: MeshData,
  lid: MeshData,
  dz: number,
  step = 1
): { readonly mm: number; readonly x: number; readonly y: number } {
  const bb = boundingBox(lid.vertices);
  let worst = { mm: 0, x: 0, y: 0 };
  for (let x = bb.minX; x <= bb.maxX; x += step) {
    for (let y = bb.minY; y <= bb.maxY; y += step) {
      const mm = interferenceAt(bin, lid, x, y, dz);
      if (mm > worst.mm) worst = { mm, x, y };
    }
  }
  return worst;
}

/**
 * Millimetres of seated click rail with no bin lip above it to hook.
 *
 * The counterpart to {@link worstSeatInterference}, and the reason that probe
 * is not enough on its own: a wall cutout or a handle hole is an ABSENCE, so a
 * rail hanging over one collides with nothing, and every interference sweep
 * reports clean while the lid holds by that stretch not at all. This asks the
 * opposite question — wherever the lid has rail, does the bin still have lip?
 *
 * Both terms are read off the two meshes. The only number derived from params
 * is {@link binLipTopZ}, the seat plane every other probe in this file already
 * depends on, so a slip there fails those too rather than hiding here.
 *
 * Reads outermost crossings, never {@link verticalSolidSpans}, for the reason
 * {@link magnetSeatGap} does: the bin's coincident socket seam leaves an odd
 * crossing count, and pairing it into spans reports the cavity as solid. Both
 * questions here are about a single surface, so the parity-free read is also
 * the direct one.
 *
 * Two columns per sample, each chosen by measuring the real section:
 *
 *  - RAIL, {@link RAIL_PROBE_INBOARD} inside the lid's rail spine.
 *  - LIP, {@link LIP_PROBE_INBOARD} inside the bin's outer face. The lip's
 *    outer chamfer descends 1:1, so an intact rim's top surface lands exactly
 *    that far below the lip top, while a cutout — whose overshoot clears the
 *    lip entirely — drops the column to the cut floor or the cavity.
 */
const LIP_PROBE_INBOARD = 1;

export function ungrippedRailMm(
  bin: MeshData,
  lid: MeshData,
  p: BinParams,
  dz: number,
  step = 1
): number {
  const lipTop = binLipTopZ(p);
  const lidBB = boundingBox(lid.vertices);
  const binBB = boundingBox(bin.vertices);
  const railInset = RAIL_SPINE_INSET + RAIL_PROBE_INBOARD;

  const hasRail = (x: number, y: number): boolean => railPresentAt(lid, x, y, dz, lipTop);
  const hasLip = (x: number, y: number): boolean => {
    const top = columnCrossings(bin, x, y).at(-1);
    // 0.2mm absorbs tessellation on the chamfer; the defect is whole
    // millimetres, since a cutout takes the rim down to its own floor.
    return top !== undefined && top >= lipTop - LIP_PROBE_INBOARD - 0.2;
  };

  let ungripped = 0;
  // Both parts move together under overhang, so a world along-axis coordinate
  // addresses the same place on each. The cross-axis lines come from each
  // part's OWN bounds, which is what keeps the two probes on their own feature.
  const sweep = (alongX: boolean, far: boolean): void => {
    const lo = alongX ? lidBB.minX : lidBB.minY;
    const hi = alongX ? lidBB.maxX : lidBB.maxY;
    const railCross = far
      ? (alongX ? lidBB.maxY : lidBB.maxX) - railInset
      : (alongX ? lidBB.minY : lidBB.minX) + railInset;
    const binCross = far
      ? (alongX ? binBB.maxY : binBB.maxX) - LIP_PROBE_INBOARD
      : (alongX ? binBB.minY : binBB.minX) + LIP_PROBE_INBOARD;
    for (let s = lo + CORNER_SKIP; s <= hi - CORNER_SKIP; s += step) {
      if (!hasRail(alongX ? s : railCross, alongX ? railCross : s)) continue;
      if (!hasLip(alongX ? s : binCross, alongX ? binCross : s)) ungripped += step;
    }
  };
  sweep(true, true);
  sweep(true, false);
  sweep(false, true);
  sweep(false, false);
  return ungripped;
}

/**
 * Narrowest gap (mm) between a bin magnet pad's top face and the seated lid
 * boss's magnet face, across every magnet. Negative means they interpenetrate,
 * so the pads prop the lid off its lip.
 *
 * This is the number the design is built around (`LID_MAGNET_SEAT_GAP`), and
 * measuring it on the two real meshes is the only check independent of the
 * seat-plane arithmetic — every helper on both sides derives from that one
 * expression, so a test written in terms of it can only prove self-consistency.
 *
 * Probes the solid ring between the pocket wall and the boss wall: on the magnet
 * axis BOTH parts are hollow, so a centre column measures pocket floors rather
 * than mating faces. The angles stay off the X/Y axes, which are full of
 * fan-triangulation edges. Reads the outermost crossings rather than paired
 * spans — the bin's coincident socket seam leaves an odd crossing count, which
 * pairs the pad's underside up as though it were the top face.
 */
export function magnetSeatGap(bin: MeshData, lid: MeshData, p: BinParams, dz: number): number {
  const { diameter, edgeMagnets } = p.lid.retentionMagnet;
  const bossR = retentionBossRadius(diameter);
  const positions = retentionMagnetPositions(
    p.width,
    p.depth,
    p.gridUnitMm,
    p.gridUnitMmY ?? p.gridUnitMm,
    retentionMagnetInset(diameter),
    edgeMagnets,
    bossR
  );
  const r = (diameter / 2 + bossR) / 2;
  let narrowest = Infinity;
  for (const { x, y } of positions) {
    for (const deg of [30, 120, 210, 300]) {
      const t = (deg * Math.PI) / 180;
      const px = x + r * Math.cos(t);
      const py = y + r * Math.sin(t);
      const padTop = columnCrossings(bin, px, py).at(-1);
      const bossBottom = columnCrossings(lid, px, py).at(0);
      if (padTop === undefined || bossBottom === undefined) {
        throw new Error(`no surface at magnet probe (${px.toFixed(2)}, ${py.toFixed(2)})`);
      }
      narrowest = Math.min(narrowest, bossBottom + dz - padTop);
    }
  }
  return narrowest;
}
