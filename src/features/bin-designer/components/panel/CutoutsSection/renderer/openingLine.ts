import * as THREE from 'three';
import { OPENING_COLOR, RENDER_ORDER } from './constants';

/** The closed dashed line around one ring of an opening. */
export function openingLine(ring: readonly { x: number; y: number }[]): THREE.Line {
  const points = [...ring, ring[0]].map((p) => new THREE.Vector3(p.x, p.y, 0.06));
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineDashedMaterial({
    color: new THREE.Color(OPENING_COLOR),
    transparent: true,
    opacity: 0.9,
    depthTest: false,
    dashSize: 1.5,
    gapSize: 1,
  });
  const line = new THREE.Line(geometry, material);
  // A dashed material draws solid until the line distances exist.
  line.computeLineDistances();
  line.renderOrder = RENDER_ORDER.OPENING;
  return line;
}
