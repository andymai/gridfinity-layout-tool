/**
 * STL imprint actions: place an imprint with its mesh, and replace one with a
 * path pocket of its outline. `set` is the slice's wrapped setter.
 */

import { original } from 'immer';
import type { Cutout } from '../../types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { MAX_MESH_TRIANGLES_PER_DESIGN, meshTrianglesTotal } from '@/shared/generation/meshAsset';
import { meshAsPathCutout } from '../../utils/meshOutlinePath';
import { pushHistoryEntry } from '../helpers';
import { gcMeshAssets, nextTopZIndexIn } from './cutoutSliceHelpers';
import type { Set } from './cutoutSliceHelpers';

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

    convertMeshToOutline: (id: string): boolean => {
      let converted = false;
      set((state) => {
        // The fit walks thousands of silhouette points, so it reads the base state, not the draft.
        const { cutouts, meshAssets } = original(state.params);
        const mesh = cutouts.find((c) => c.id === id);
        if (mesh?.meshId === undefined) return;
        const path = meshAsPathCutout(mesh, meshAssets?.[mesh.meshId]);
        if (!path) return;
        pushHistoryEntry(state);
        state.params.cutouts = state.params.cutouts.map((c) => (c.id === id ? path : c));
        gcMeshAssets(state);
        converted = true;
      });
      return converted;
    },
  };
}
