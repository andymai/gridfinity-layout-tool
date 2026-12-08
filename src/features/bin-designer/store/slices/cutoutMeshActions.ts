/**
 * STL imprint actions: place an imprint with its mesh, and replace one with a
 * path pocket of its outline. `set` is the slice's wrapped setter.
 */

import { original } from 'immer';
import { err, isErr, OK, type Result, type Unit } from '@/core/result';
import type { Cutout } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { MAX_MESH_TRIANGLES_PER_DESIGN, meshTrianglesTotal } from '@/shared/generation/meshAsset';
import type { MeshOutlineFailure } from '@/features/bin-designer/types/meshOutline';
import { meshAsPathCutout } from '@/features/bin-designer/utils/meshOutlinePath';
import { pushHistoryEntry } from '@/features/bin-designer/store/helpers';
import {
  gcMeshAssets,
  nextTopZIndexIn,
  type Set,
} from '@/features/bin-designer/store/slices/cutoutSliceHelpers';

export function createCutoutMeshActions(set: Set) {
  return {
    addMeshCutout: (cutout: Cutout, asset: MeshAssetEntry) => {
      const meshId = cutout.meshId;
      if (cutout.shape !== 'mesh' || meshId === undefined) return;
      set((state) => {
        const existing = state.params.meshAssets ?? {};
        const next = { ...existing, [meshId]: asset };
        if (meshTrianglesTotal(next) > MAX_MESH_TRIANGLES_PER_DESIGN) return;
        pushHistoryEntry(state);
        state.params.meshAssets = next;
        // The bin's array regardless of the editor target: a lid cutout cannot be
        // a mesh imprint, and `gcMeshAssets` counts references there. The z-index
        // has to rank against that same array, or the imprint lands on the lid's
        // next layer instead of the bin's.
        const placed =
          cutout.zIndex !== undefined
            ? cutout
            : { ...cutout, zIndex: nextTopZIndexIn(state.params.cutouts) };
        state.params.cutouts = [...state.params.cutouts, placed];
      });
    },

    convertMeshToOutline: (id: string): Result<Unit, MeshOutlineFailure> => {
      let result: Result<Unit, MeshOutlineFailure> = err('notImprint');
      set((state) => {
        // The fit walks thousands of silhouette points, so it reads the base state, not the draft.
        const { cutouts, meshAssets } = original(state.params);
        const mesh = cutouts.find((c) => c.id === id);
        if (!mesh) return;
        const path = meshAsPathCutout(mesh, mesh.meshId ? meshAssets?.[mesh.meshId] : undefined);
        if (isErr(path)) {
          result = path;
          return;
        }
        pushHistoryEntry(state);
        state.params.cutouts = state.params.cutouts.map((c) => (c.id === id ? path.value : c));
        gcMeshAssets(state);
        result = OK;
      });
      return result;
    },
  };
}
