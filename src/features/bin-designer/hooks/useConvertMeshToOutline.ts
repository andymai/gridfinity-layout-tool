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

export function useConvertMeshToOutline(): (id: string) => Promise<void> {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  return useCallback(
    async (id: string) => {
      const failed = () => addToast(t('binDesigner.cutouts.stlImport.outlineFailed'), 'error');
      const session = useDesignerStore.getState().designSession;
      // The fit code stays out of the startup bundle until someone uses it.
      const converter = await import('@/features/bin-designer/utils/meshOutlinePath').catch(
        () => null
      );
      // A copy of a design keeps its cutout ids, so the id alone could match a design opened meanwhile.
      if (useDesignerStore.getState().designSession !== session) return;
      if (!converter) {
        failed();
        return;
      }
      const result = useDesignerStore
        .getState()
        .convertMeshToOutline(id, converter.meshAsPathCutout);
      if (isOk(result) || result.error === 'notImprint') return;
      if (result.error === 'fit') failed();
      else addToast(t(MESH_OUTLINE_BLOCK_KEYS[result.error]), 'info');
    },
    [addToast, t]
  );
}
