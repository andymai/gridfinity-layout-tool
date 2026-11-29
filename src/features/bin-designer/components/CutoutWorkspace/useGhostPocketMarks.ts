import { useMemo } from 'react';
import { useGhostPockets } from '@/features/bin-designer/store/ghostPockets';
import type { Cutout, CutoutTarget } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import {
  ghostPocketMarks,
  type GhostMarks,
} from '../panel/CutoutsSection/renderer/ghostPocketMarks';

/** The ghost pockets shown for the board on screen, as marks to draw, or null. */
export function useGhostPocketMarks(
  target: CutoutTarget,
  cutouts: readonly Cutout[],
  meshAssets: Readonly<Record<string, MeshAssetEntry>> | undefined
): GhostMarks | null {
  const ghosts = useGhostPockets((s) => s.ghosts);
  return useMemo(
    () =>
      ghosts && ghosts.target === target ? ghostPocketMarks(ghosts, cutouts, meshAssets) : null,
    [ghosts, target, cutouts, meshAssets]
  );
}
