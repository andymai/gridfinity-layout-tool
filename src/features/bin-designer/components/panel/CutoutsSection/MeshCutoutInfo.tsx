/**
 * Info block for a mesh imprint cutout's imported source: file name, triangle
 * count, and physical size. The footprint comes from the mesh, so its shape
 * has nothing to edit until "Use as outline" makes it a path pocket.
 */

import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeshAssetOutlines } from '@/shared/hooks/useMeshOutlines';
import {
  MESH_OUTLINE_BLOCK_KEYS,
  useConvertMeshToOutline,
} from '../../../hooks/useConvertMeshToOutline';
import { meshOutlineBlock } from '../../../utils/meshOutlinePath';

interface MeshCutoutInfoProps {
  readonly cutout: Cutout;
  readonly disabled?: boolean;
}

export function MeshCutoutInfo({ cutout, disabled = false }: MeshCutoutInfoProps) {
  const t = useTranslation();
  const asset = useDesignerStore((s) =>
    cutout.meshId !== undefined ? s.params.meshAssets?.[cutout.meshId] : undefined
  );
  // Loads the mesh file's outline and renders again when it arrives.
  useMeshAssetOutlines(asset);
  const convert = useConvertMeshToOutline();
  if (!asset) return null;

  const { sizeMm } = asset;
  const block = meshOutlineBlock(asset);
  return (
    <div className="space-y-1">
      <div className="rounded border border-stroke-subtle bg-surface px-2 py-1.5 text-xs text-content-secondary">
        <div className="truncate font-medium text-content" title={asset.name}>
          {asset.name}
        </div>
        <div>
          {`${sizeMm.x.toFixed(1)} × ${sizeMm.y.toFixed(1)} × ${sizeMm.z.toFixed(1)} mm`}
          {' · '}
          {t('binDesigner.cutouts.stlImport.triangles', { count: asset.triangleCount })}
        </div>
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-full"
        disabled={disabled || block !== null}
        onClick={() => convert(cutout.id)}
      >
        {t('binDesigner.cutouts.stlImport.useAsOutline')}
      </Button>
      <p className="text-micro text-content-tertiary">
        {block === null
          ? t('binDesigner.cutouts.stlImport.useAsOutlineHint')
          : t(MESH_OUTLINE_BLOCK_KEYS[block])}
      </p>
    </div>
  );
}
