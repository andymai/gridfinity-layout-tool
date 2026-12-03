import * as THREE from 'three';
import type { AlignmentGuide } from '../geometry';
import { RENDER_ORDER, ACCENT_COLOR_HEX } from './constants';

const ACCENT_COLOR = new THREE.Color(ACCENT_COLOR_HEX);
const MARKER_SIZE_PX = 3;
const MARKER_SEGMENTS = 8;
const NEAR_DASH_PX = 4;
export const NEAR_OPACITY = 0.55;
const Z = 0.03;

function guideEnds(
  guide: AlignmentGuide,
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
  guides: readonly AlignmentGuide[],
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

/** A small circle at each end of every guide, as line segments. */
function markersOf(
  guides: readonly AlignmentGuide[],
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

/**
 * The objects that draw a set of guides at a camera zoom (pixels per mm): a
 * faint dashed line for each guide that is near, and a solid line with a small
 * circle at each end for each guide that is aligned. Dashes and circles keep
 * their size on screen at every zoom.
 */
export function smartGuideLines(
  guides: readonly AlignmentGuide[],
  binWidth: number,
  binDepth: number,
  zoom: number
): THREE.LineSegments[] {
  const near = guides.filter((g) => g.state === 'near');
  const aligned = guides.filter((g) => g.state === 'aligned');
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

  if (aligned.length > 0) {
    const material = new THREE.LineBasicMaterial({ color: ACCENT_COLOR, depthTest: false });
    objects.push(
      new THREE.LineSegments(segmentsOf(aligned, binWidth, binDepth), material),
      new THREE.LineSegments(
        markersOf(aligned, binWidth, binDepth, MARKER_SIZE_PX / zoom),
        material
      )
    );
  }

  for (const obj of objects) obj.renderOrder = RENDER_ORDER.SMART_GUIDES;
  return objects;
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
