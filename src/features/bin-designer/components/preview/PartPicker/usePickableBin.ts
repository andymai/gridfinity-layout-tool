import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';
import { FeatureTag } from '@/shared/types/generation';

export interface PickableBin {
  readonly mesh: TaggedMesh;
  readonly parts: readonly BinPart[];
}

/**
 * The bin on screen and its parts. An edit changes the design at once and the
 * mesh later, so the parts stay those of the design that the mesh was built from.
 */
export function usePickableBin(): PickableBin | null {
  const { mesh, params } = useDisplayedDesigner(
    useShallow((s) => ({ mesh: s.generation.mesh, params: s.params }))
  );
  const [built, setBuilt] = useState({ mesh, params });
  if (built.mesh !== mesh) setBuilt({ mesh, params });

  return useMemo(() => {
    const { vertices, indices, faceGroups } = built.mesh ?? {};
    if (!vertices || !indices) return null;
    // A fast draft marks every face as unknown, which says no more than no tags.
    const tagged = faceGroups?.some(({ tag }) => tag !== FeatureTag.UNKNOWN) === true;
    return {
      mesh: { vertices, indices, faceGroups: tagged ? faceGroups : null },
      parts: binParts(built.params),
    };
  }, [built]);
}
