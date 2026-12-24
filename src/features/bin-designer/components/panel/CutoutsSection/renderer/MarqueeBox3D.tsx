/**
 * WebGL marquee selection rectangle.
 *
 * Translucent fill with dashed outline. Coordinates in world mm, Y-up.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import { RENDER_ORDER } from './constants';
import { useHighlight } from './highlight';

interface MarqueeBox3DProps {
  /** Marquee origin X in mm */
  readonly x: number;
  /** Marquee origin Y in mm */
  readonly y: number;
  /** Marquee width in mm (can be negative) */
  readonly width: number;
  /** Marquee depth in mm (can be negative) */
  readonly depth: number;
}

export function MarqueeBox3D({ x, y, width, depth }: MarqueeBox3DProps) {
  const { accent } = useHighlight();
  // Normalize to positive dimensions
  const minX = Math.min(x, x + width);
  const minY = Math.min(y, y + depth);
  const w = Math.abs(width);
  const d = Math.abs(depth);

  // Outline as THREE.Line (avoids JSX <line> → SVG conflict)
  const lineObj = useMemo(() => {
    const points = [
      new THREE.Vector3(minX, minY, 0.06),
      new THREE.Vector3(minX + w, minY, 0.06),
      new THREE.Vector3(minX + w, minY + d, 0.06),
      new THREE.Vector3(minX, minY + d, 0.06),
      new THREE.Vector3(minX, minY, 0.06),
    ];
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineDashedMaterial({
      color: accent,
      dashSize: 2,
      gapSize: 1,
      transparent: true,
      opacity: 0.8,
      depthTest: false,
    });
    const line = new THREE.Line(geometry, material);
    line.computeLineDistances();
    line.renderOrder = RENDER_ORDER.MARQUEE;
    return line;
  }, [minX, minY, w, d, accent]);

  return (
    <group renderOrder={RENDER_ORDER.MARQUEE}>
      {/* Fill */}
      <mesh position={[minX + w / 2, minY + d / 2, 0.055]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color={accent} transparent opacity={0.1} depthTest={false} />
      </mesh>

      {/* Dashed outline */}
      <primitive object={lineObj} />
    </group>
  );
}
