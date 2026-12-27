import type { BinId } from '@/core/types';
import type { BinRenderData } from '@/shared/hooks/useExplodedLayerView';
import { BinMesh } from '../BinMesh';
import { LinkedBinMesh } from './LinkedBinMesh';
import { designEntryFor, shapeBoxes } from './placement';
import type { DesignGeometryEntry } from './useDesignGeometries';

interface SelectedBinProps {
  binData: BinRenderData;
  designGeometries: Map<BinId, DesignGeometryEntry>;
  gridUnitMm: number;
  gridUnitMmY: number;
}

/**
 * A selected bin with glow: renders the linked design's real mesh when it is
 * resolved, otherwise the stylized box (with divider fallback).
 */
export function SelectedBin({
  binData,
  designGeometries,
  gridUnitMm,
  gridUnitMmY,
}: SelectedBinProps) {
  const entry = designEntryFor(binData, designGeometries);
  return entry ? (
    <LinkedBinMesh
      binData={binData}
      entry={entry}
      gridUnitMm={gridUnitMm}
      gridUnitMmY={gridUnitMmY}
      isSelected={true}
    />
  ) : (
    shapeBoxes(binData).map((part, i) => (
      <BinMesh
        key={i}
        bin={part.bin}
        x={part.x}
        y={part.y}
        z={part.z}
        height={part.height}
        color={part.color}
        opacity={part.opacity}
        isSelected={true}
        dividers={part.dividers}
        shear={part.shear}
        overhang={part.overhang}
      />
    ))
  );
}
