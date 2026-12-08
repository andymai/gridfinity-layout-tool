import type { Result } from '@/core/result';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import type { Cutout } from '@/features/bin-designer/types/cutout';

/**
 * Why an STL imprint cannot become an outline before a fit is tried: its mesh
 * file has not arrived, or its silhouette is in more than one part, which one
 * path cannot hold.
 */
export type MeshOutlineBlock = 'pending' | 'parts';

/** Why an imprint did not become a path pocket. `fit`: the fitted outline would not cut as drawn. */
export type MeshOutlineFailure = 'notImprint' | MeshOutlineBlock | 'fit';

/** `meshAsPathCutout`, which the store takes as an argument so the fit code loads only on use. */
export type MeshToPath = (
  mesh: Cutout,
  asset: MeshAssetEntry | undefined
) => Result<Cutout, MeshOutlineFailure>;
