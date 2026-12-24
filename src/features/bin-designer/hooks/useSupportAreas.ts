import { useMemo } from 'react';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { SupportsResult } from '@/shared/components/preview/bars/DisplayMenu';
import { supportAreas } from '@/shared/utils/supportAreas';

type SupportsCheck =
  | { readonly result: 'found'; readonly surface: Float32Array }
  | { readonly result: Exclude<SupportsResult, 'found'> };

/** Where the bin on screen hangs in the air as it prints. Only its exact shape can tell. */
export function useSupportAreas(on: boolean): SupportsCheck {
  const isBuilt = useDisplayedDesigner(({ generation }) => generation.status === 'complete');
  /** The exact shape of some bins takes too long, so their draft stays. */
  const isDraft = useDisplayedDesigner(({ generation }) => generation.isDraft);
  const mesh = useDisplayedDesigner(({ generation }) => generation.mesh);
  return useMemo(() => {
    if (!on || !isBuilt || !mesh?.vertices || !mesh.indices) return { result: 'waiting' };
    // A pocket from a file is solid until the file is there.
    if (mesh.pendingCutouts?.length) return { result: 'waiting' };
    if (isDraft) return { result: 'tooDetailed' };
    const surface = supportAreas({ vertices: mesh.vertices, indices: mesh.indices });
    return surface.length > 0 ? { result: 'found', surface } : { result: 'none' };
  }, [on, isBuilt, isDraft, mesh]);
}
