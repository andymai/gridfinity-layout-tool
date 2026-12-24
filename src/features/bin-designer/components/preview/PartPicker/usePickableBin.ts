import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';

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
    return { mesh: { vertices, indices, faceGroups }, parts: binParts(built.params) };
  }, [built]);
}
