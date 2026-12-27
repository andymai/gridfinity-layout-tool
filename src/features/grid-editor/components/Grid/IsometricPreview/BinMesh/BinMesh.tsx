import { memo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { Bin } from '@/core/types';
import {
  useBinGeometry,
  type BinDividersSpec,
  type BinShear,
  type BoxOverhang,
} from '@/shared/hooks/useBinGeometry';

interface BinMeshProps {
  bin: Bin;
  color: string;
  opacity: number;
  x: number;
  y: number;
  z: number;
  height: number;
  isSelected?: boolean;
  dividers?: BinDividersSpec;
  shear?: BinShear;
  overhang?: BoxOverhang;
}

/**
 * Bin mesh with custom open-top geometry and per-face vertex colors.
 * Uses world-space lighting for realistic shadows and highlights.
 * Includes rounded corners for polished appearance.
 */
export const BinMesh = memo(function BinMesh({
  x,
  y,
  z,
  bin,
  color,
  opacity,
  height,
  isSelected = false,
  dividers,
  shear,
  overhang,
}: BinMeshProps) {
  const materialRef = useRef<THREE.MeshStandardMaterial>(null);

  const geometry = useBinGeometry({
    width: bin.width,
    depth: bin.depth,
    height,
    baseColor: color,
    dividers,
    shear,
    overhang,
  });

  // Animate emissive intensity for selected bins (slow pulse).
  // This component is only mounted for selected bins (non-selected use MergedBinMeshes),
  // so this callback only runs for the small number of actively selected bins.
  useFrame(({ clock }) => {
    if (materialRef.current && isSelected) {
      const pulse = 0.4 + Math.sin(clock.elapsedTime * Math.PI) * 0.1;
      materialRef.current.emissiveIntensity = pulse;
    }
  });

  return (
    <mesh position={[x, y, z]} geometry={geometry}>
      <meshStandardMaterial
        ref={materialRef}
        vertexColors
        roughness={0.4} // Smoother finish for vibrant colors
        metalness={0} // Non-metallic
        transparent={opacity < 1}
        opacity={opacity}
        depthWrite={opacity === 1}
        flatShading={false} // Smooth shading for rounded corners
        side={THREE.DoubleSide} // Fixes clipping from incorrect face winding
        emissive={color}
        emissiveIntensity={isSelected ? 0.4 : 0.2}
      />
    </mesh>
  );
});
