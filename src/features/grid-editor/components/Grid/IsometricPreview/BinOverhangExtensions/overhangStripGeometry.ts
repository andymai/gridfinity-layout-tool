import * as THREE from 'three';
import type { OverhangStrip, StripOutline } from './binOverhangStrips';

type Point = readonly [number, number, number];

/** The strip as a closed solid, around its own `position`. */
export function overhangStripGeometry(strip: OverhangStrip): THREE.BufferGeometry {
  const [cx, cy, cz] = strip.position;
  const ring = (o: StripOutline): Point[] => [
    [o.x0 - cx, o.y0 - cy, o.z - cz],
    [o.x1 - cx, o.y0 - cy, o.z - cz],
    [o.x1 - cx, o.y1 - cy, o.z - cz],
    [o.x0 - cx, o.y1 - cy, o.z - cz],
  ];
  const positions: number[] = [];
  const quad = (a: Point, b: Point, c: Point, d: Point): void => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const rings = strip.outlines.map(ring);
  const foot = rings[0];
  const rim = rings[rings.length - 1];
  quad(foot[3], foot[2], foot[1], foot[0]);
  quad(rim[0], rim[1], rim[2], rim[3]);
  for (let i = 1; i < rings.length; i++) {
    const [low, high] = [rings[i - 1], rings[i]];
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      quad(low[j], low[k], high[k], high[j]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
