import { memo } from 'react';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type { BedCapacity } from '@/core/constants';
import type { BoxReach } from '@/shared/hooks/useBinGeometry';
import { getSplitPositions } from '@/shared/utils/splitPositions';

// Hoisted constant to avoid allocation on every render
const AMBER_COLOR = new THREE.Color(0xfbbf24); // rgb(251, 191, 36)

interface SplitLineOverlayProps {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  maxGridUnits: Pick<BedCapacity, 'width' | 'depth' | 'pieces'>;
  /** How far the rim stands past the footprint, which the lines cross to its edges. */
  rim?: BoxReach;
  opacity: number;
}

/** Cut positions between `sizes`, counted from the axis start. */
function cutsBetween(sizes: readonly number[]): number[] {
  const cuts: number[] = [];
  let at = 0;
  for (let i = 0; i < sizes.length - 1; i++) {
    at += sizes[i];
    cuts.push(at);
  }
  return cuts;
}

/**
 * Renders dashed amber split lines on the top face of oversized bins, between
 * the pieces the bed capacity carries, which are the ones the export cuts.
 */
export const SplitLineOverlay = memo(function SplitLineOverlay({
  x,
  y,
  z,
  width,
  depth,
  height,
  maxGridUnits,
  rim,
  opacity,
}: SplitLineOverlayProps) {
  // Only render if bin is oversized
  if (width <= maxGridUnits.width && depth <= maxGridUnits.depth) {
    return null;
  }

  const topZ = z + height;

  const { pieces } = maxGridUnits;
  const xSplits = pieces
    ? cutsBetween(pieces.widths)
    : getSplitPositions(width, maxGridUnits.width);
  const ySplits = pieces
    ? cutsBetween(pieces.depths)
    : getSplitPositions(depth, maxGridUnits.depth);

  // Amber color matching UI warning, with opacity for dimmed bins
  const lineOpacity = opacity < 1 ? 0.4 : 0.9;

  return (
    <group>
      {/* Vertical split lines (parallel to Y axis) at X positions */}
      {xSplits.map((splitX, i) => (
        <Line
          key={`x-${i}`}
          points={[
            [x + splitX, y - (rim?.front ?? 0), topZ],
            [x + splitX, y + depth + (rim?.back ?? 0), topZ],
          ]}
          color={AMBER_COLOR}
          lineWidth={1.5}
          dashed
          dashScale={10}
          dashSize={0.4}
          gapSize={0.3}
          transparent
          opacity={lineOpacity}
        />
      ))}

      {/* Horizontal split lines (parallel to X axis) at Y positions */}
      {ySplits.map((splitY, i) => (
        <Line
          key={`y-${i}`}
          points={[
            [x - (rim?.left ?? 0), y + splitY, topZ],
            [x + width + (rim?.right ?? 0), y + splitY, topZ],
          ]}
          color={AMBER_COLOR}
          lineWidth={1.5}
          dashed
          dashScale={10}
          dashSize={0.4}
          gapSize={0.3}
          transparent
          opacity={lineOpacity}
        />
      ))}
    </group>
  );
});
