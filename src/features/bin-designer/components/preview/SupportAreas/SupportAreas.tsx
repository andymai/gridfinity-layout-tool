import { useMemo } from 'react';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { boundOf, clippedSurface } from '@/shared/components/preview/parts/clippedSurface';
import { PartTint } from '@/shared/components/preview/parts/PartTint';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';

interface SupportAreasProps {
  /** Three corners a triangle, nine numbers each. */
  readonly surface: Float32Array;
  readonly color: string;
  /** The plane that cuts the bin on screen. */
  readonly cut: CutPlaneEquation | null;
}

/** Marks where a bin hangs in the air as it prints. */
export function SupportAreas({ surface, color, cut }: SupportAreasProps) {
  const shown = useMemo(() => {
    if (!cut) return surface;
    const indices = Uint32Array.from({ length: surface.length / 3 }, (_, i) => i);
    return clippedSurface({ vertices: surface, indices }, [[boundOf(cut, PREVIEW_Z_OFFSET)]]);
  }, [surface, cut]);
  if (shown.length === 0) return null;
  return (
    <group position={[0, 0, PREVIEW_Z_OFFSET]}>
      <PartTint surface={shown} color={color} selected={false} warns />
    </group>
  );
}
