import { useCallback } from 'react';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { MeshOutlineBlock } from '@/features/bin-designer/types/meshOutline';

export const MESH_OUTLINE_BLOCK_KEYS = {
  pending: 'binDesigner.cutouts.stlImport.outlinePending',
  parts: 'binDesigner.cutouts.stlImport.outlineParts',
} as const satisfies Record<MeshOutlineBlock, string>;

export function useConvertMeshToOutline(): (id: string) => void {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  return useCallback(
    (id: string) => {
      const result = useDesignerStore.getState().convertMeshToOutline(id);
      if (isOk(result) || result.error === 'notImprint') return;
      if (result.error === 'fit') {
        addToast(t('binDesigner.cutouts.stlImport.outlineFailed'), 'error');
      } else {
        addToast(t(MESH_OUTLINE_BLOCK_KEYS[result.error]), 'info');
      }
    },
    [addToast, t]
  );
}
