import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';
import type { CompartmentConfig } from '@/shared/types/bin';
import { FeatureTag } from '@/shared/types/generation';

export interface PickableBin {
  readonly mesh: TaggedMesh;
  readonly parts: readonly BinPart[];
  readonly compartments: CompartmentConfig;
}

/**
 * The bin on screen and its parts. An edit changes the design at once and the
 * mesh later, so the parts stay those of the design that the mesh was built from.
 * Null while that design is not known: a build that was running at the start may
 * leave the mesh of an older design on screen until it is done.
 */
export function usePickableBin(): PickableBin | null {
  const { mesh, params, building } = useDisplayedDesigner(
    useShallow((s) => ({
      mesh: s.generation.mesh,
      params: s.params,
      building: s.generation.status === 'generating',
    }))
  );
  const [built, setBuilt] = useState<{ mesh: typeof mesh; params: BinParams | null }>({
    mesh,
    params: building ? null : params,
  });
  if (built.mesh !== mesh) setBuilt({ mesh, params });

  return useMemo(() => {
    const { vertices, indices, faceGroups } = built.mesh ?? {};
    if (!vertices || !indices || !built.params) return null;
    // A fast draft marks every face as unknown, which says no more than no tags.
    const tagged = faceGroups?.some(({ tag }) => tag !== FeatureTag.UNKNOWN) === true;
    return {
      mesh: { vertices, indices, faceGroups: tagged ? faceGroups : null },
      parts: binParts(built.params),
      compartments: built.params.compartments,
    };
  }, [built]);
}
