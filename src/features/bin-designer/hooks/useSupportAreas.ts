import { useMemo } from 'react';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { supportAreas } from '@/shared/utils/supportAreas';

/** Where the bin on screen hangs in the air as it prints. Null until its exact shape is built. */
export function useSupportAreas(on: boolean): Float32Array | null {
  const mesh = useDisplayedDesigner(({ generation }) =>
    on && generation.status === 'complete' ? generation.mesh : null
  );
  return useMemo(() => {
    if (!mesh?.vertices || !mesh.indices) return null;
    return supportAreas({ vertices: mesh.vertices, indices: mesh.indices });
  }, [mesh]);
}
