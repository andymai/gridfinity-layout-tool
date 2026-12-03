import { useEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLoadedMeshAssets } from '@/shared/hooks/useMeshOutlines';
import type { CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import type { PreviewMap } from '../cutoutInteractionTypes';
import { placeSurfaceOpenings } from '../surfaceOpenings';
import { openingLine } from './openingLine';

interface SurfaceOpenings3DProps {
  readonly cutouts: readonly Cutout[];
  readonly preview: PreviewMap;
  readonly frame: CutoutDepthFrame;
}

export function SurfaceOpenings3D({ cutouts, preview, frame }: SurfaceOpenings3DProps) {
  const meshAssets = useLoadedMeshAssets(useDesignerStore((s) => s.params.meshAssets));
  const openings = useMemo(
    () => placeSurfaceOpenings(cutouts, preview, frame, meshAssets),
    [cutouts, preview, frame, meshAssets]
  );
  return (
    <>
      {openings.map((o) => (
        <OpeningOutline key={`opening-${o.key}`} ring={o.ring} />
      ))}
    </>
  );
}

function OpeningOutline({ ring }: { ring: readonly { x: number; y: number }[] }) {
  const line = useMemo(() => openingLine(ring), [ring]);

  // <primitive> does not dispose what it is handed.
  useEffect(
    () => () => {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    },
    [line]
  );

  return <primitive object={line} />;
}
