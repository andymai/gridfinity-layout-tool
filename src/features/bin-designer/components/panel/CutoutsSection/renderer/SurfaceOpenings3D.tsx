import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLoadedMeshAssets } from '@/shared/hooks/useMeshOutlines';
import type { CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import type { PreviewMap } from '../cutoutInteractionTypes';
import { placeSurfaceOpenings } from '../surfaceOpenings';
import { OPENING_COLOR, RENDER_ORDER } from './constants';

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
  const line = useMemo(() => {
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
    const obj = new THREE.Line(geometry, material);
    // A dashed material draws solid until the line distances exist.
    obj.computeLineDistances();
    obj.renderOrder = RENDER_ORDER.OPENING;
    return obj;
  }, [ring]);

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
