import { useCallback } from 'react';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '../store';
import { meshOutlineBlock, type MeshOutlineBlock } from '../utils/meshOutlinePath';

export const MESH_OUTLINE_BLOCK_KEYS = {
  pending: 'binDesigner.cutouts.stlImport.outlinePending',
  parts: 'binDesigner.cutouts.stlImport.outlineParts',
} as const satisfies Record<MeshOutlineBlock, string>;

/** Replaces an STL imprint with a path pocket of its outline, or says in a toast why it cannot. */
export function useConvertMeshToOutline(): (id: string) => void {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  return useCallback(
    (id: string) => {
      const { params, convertMeshToOutline } = useDesignerStore.getState();
      const cutout = params.cutouts.find((c) => c.id === id);
      if (cutout?.shape !== 'mesh' || cutout.meshId === undefined) return;
      const block = meshOutlineBlock(params.meshAssets?.[cutout.meshId]);
      if (block !== null) {
        addToast(t(MESH_OUTLINE_BLOCK_KEYS[block]), 'info');
        return;
      }
      if (!convertMeshToOutline(id)) {
        addToast(t('binDesigner.cutouts.stlImport.outlineFailed'), 'error');
      }
    },
    [addToast, t]
  );
}
