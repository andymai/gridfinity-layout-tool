import * as THREE from 'three';
import type { AlignmentGuide, GapGuide, LineGuide } from '../geometry';
import { SAME_MM } from '../equalGaps';
import { RENDER_ORDER, ACCENT_COLOR_HEX } from './constants';

const ACCENT_COLOR = new THREE.Color(ACCENT_COLOR_HEX);
const MARKER_SIZE_PX = 3;
const MARKER_SEGMENTS = 8;
const NEAR_DASH_PX = 4;
const TICK_PX = 4;
const BRACKET_INSET_PX = 2;
const CHIP_GAP_PX = 4;
export const NEAR_OPACITY = 0.55;
const Z = 0.03;

const isLine = (guide: AlignmentGuide): guide is LineGuide => guide.state !== 'gap';
const isGap = (guide: AlignmentGuide): guide is GapGuide => guide.state === 'gap';

function guideEnds(
  guide: LineGuide,
  binWidth: number,
  binDepth: number
): [[number, number], [number, number]] {
  return guide.axis === 'x'
    ? [
        [guide.position, 0],
        [guide.position, binDepth],
      ]
    : [
        [0, guide.position],
        [binWidth, guide.position],
      ];
}

function segmentsOf(
  guides: readonly LineGuide[],
  binWidth: number,
  binDepth: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const guide of guides) {
    const [[ax, ay], [bx, by]] = guideEnds(guide, binWidth, binDepth);
    positions.push(ax, ay, Z, bx, by, Z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

function markersOf(
  guides: readonly LineGuide[],
  binWidth: number,
  binDepth: number,
  radius: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const guide of guides) {
    for (const [x, y] of guideEnds(guide, binWidth, binDepth)) {
      for (let i = 0; i < MARKER_SEGMENTS; i++) {
        const a0 = (i / MARKER_SEGMENTS) * Math.PI * 2;
        const a1 = ((i + 1) / MARKER_SEGMENTS) * Math.PI * 2;
        positions.push(
          x + Math.cos(a0) * radius,
          y + Math.sin(a0) * radius,
          Z,
          x + Math.cos(a1) * radius,
          y + Math.sin(a1) * radius,
          Z
        );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

// The shapes draw over the guides, so a tick on a shape's edge would hide.
// Each bracket stops just inside its space, where both ticks show.
function bracketsOf(gaps: readonly GapGuide[], tick: number, inset: number): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const gap of gaps) {
    const point = (along: number, across: number): number[] =>
      gap.axis === 'x' ? [along, across, Z] : [across, along, Z];
    const within = Math.min(inset, (gap.to - gap.from) / 4);
    const ends = [gap.from + within, gap.to - within];
    positions.push(...point(ends[0], gap.at), ...point(ends[1], gap.at));
    for (const end of ends) {
      positions.push(...point(end, gap.at - tick), ...point(end, gap.at + tick));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

/**
 * The objects that draw a set of guides at a camera zoom (pixels per mm): a
 * faint dashed line for each guide that is near, a solid line with a small
 * circle at each end for each guide that is aligned, and a bracket with a tick
 * at each end for each equal gap. Dashes, circles and ticks keep their size on
 * screen at every zoom.
 */
export function smartGuideLines(
  guides: readonly AlignmentGuide[],
  binWidth: number,
  binDepth: number,
  zoom: number
): THREE.LineSegments[] {
  const lines = guides.filter(isLine);
  const near = lines.filter((g) => g.state === 'near');
  const aligned = lines.filter((g) => g.state === 'aligned');
  const gaps = guides.filter(isGap);
  const objects: THREE.LineSegments[] = [];

  if (near.length > 0) {
    const dash = NEAR_DASH_PX / zoom;
    const line = new THREE.LineSegments(
      segmentsOf(near, binWidth, binDepth),
      new THREE.LineDashedMaterial({
        color: ACCENT_COLOR,
        dashSize: dash,
        gapSize: dash,
        transparent: true,
        opacity: NEAR_OPACITY,
        depthTest: false,
      })
    );
    // A dashed material draws solid until the line distances exist.
    line.computeLineDistances();
    objects.push(line);
  }

  if (aligned.length > 0 || gaps.length > 0) {
    const material = new THREE.LineBasicMaterial({ color: ACCENT_COLOR, depthTest: false });
    if (aligned.length > 0) {
      objects.push(
        new THREE.LineSegments(segmentsOf(aligned, binWidth, binDepth), material),
        new THREE.LineSegments(
          markersOf(aligned, binWidth, binDepth, MARKER_SIZE_PX / zoom),
          material
        )
      );
    }
    if (gaps.length > 0) {
      objects.push(
        new THREE.LineSegments(bracketsOf(gaps, TICK_PX / zoom, BRACKET_INSET_PX / zoom), material)
      );
    }
  }

  for (const obj of objects) obj.renderOrder = RENDER_ORDER.SMART_GUIDES;
  return objects;
}

export interface GapChip {
  readonly key: string;
  readonly text: string;
  readonly at: readonly [number, number];
  /** The chip sits above a bracket along X and right of a bracket along Y. */
  readonly side: 'above' | 'right';
}

/** The size label of each equal gap, just past the middle of its bracket, at a camera zoom. */
export function gapChips(guides: readonly AlignmentGuide[], zoom: number): GapChip[] {
  const across = (TICK_PX + CHIP_GAP_PX) / zoom;
  // Gaps the snap takes as equal can sit either side of a tenth, so each
  // takes its label from the first gap of its size.
  const sizes: number[] = [];
  const labelSize = (size: number): number => {
    const seen = sizes.find((s) => Math.abs(s - size) <= SAME_MM);
    if (seen !== undefined) return seen;
    sizes.push(size);
    return size;
  };
  return guides.filter(isGap).map((gap) => {
    const mid = (gap.from + gap.to) / 2;
    return {
      key: `${gap.axis}:${gap.from.toFixed(3)}:${gap.to.toFixed(3)}:${gap.at.toFixed(3)}`,
      // A half tenth such as 45.55 - 30 can come out as 15.5499..., so a nudge
      // rounds it up as written.
      text: `${(Math.round(labelSize(gap.to - gap.from) * 10 + 1e-6) / 10).toFixed(1)}mm`,
      at: gap.axis === 'x' ? [mid, gap.at + across] : [gap.at + across, mid],
      side: gap.axis === 'x' ? 'above' : 'right',
    };
  });
}

/** Frees the geometry and the materials of `smartGuideLines` objects, a shared material once. */
export function disposeGuideLines(lines: readonly THREE.LineSegments[]): void {
  const materials = new Set<THREE.Material>();
  for (const line of lines) {
    line.geometry.dispose();
    materials.add(line.material as THREE.Material);
  }
  for (const material of materials) material.dispose();
}
