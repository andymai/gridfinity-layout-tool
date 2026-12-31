import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TextureConfig } from '@/features/bin-designer/types/texture';
import { lidTextureUnavailable } from '@/features/bin-designer/utils/controlLocks';
import { useTranslation } from '@/i18n';
import {
  LID_TEXTURE_PLATE_MM,
  lidPlateMm,
  lidTopFace,
  planLidRelief,
  resolveLidTexture,
} from '@/shared/utils/lidTexturePlan';
import { useRaisedThickness } from '../TextureControls';

export function useLidTexture() {
  const { params, designId, updateLid } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      designId: s.currentDesignId,
      updateLid: s.updateLid,
    }))
  );
  const t = useTranslation();
  const { texture } = params.lid;
  const plateMm = lidPlateMm(params);
  const thin = plateMm < LID_TEXTURE_PLATE_MM;
  const { fromMm, note } = useRaisedThickness(designId, plateMm, LID_TEXTURE_PLATE_MM);

  const write = useCallback(
    (change: Partial<TextureConfig>) => {
      if (texture) updateLid({ texture: { ...texture, ...change } });
    },
    [texture, updateLid]
  );

  const toggle = useCallback(() => {
    if (texture) {
      updateLid({ texture: undefined });
      return;
    }
    updateLid({
      texture: { pattern: 'diamond' },
      ...(thin ? { topThicknessMm: LID_TEXTURE_PLATE_MM } : {}),
    });
    note(thin ? plateMm : null);
  }, [texture, thin, plateMm, note, updateLid]);

  const thicken = useCallback(
    () => updateLid({ topThicknessMm: LID_TEXTURE_PLATE_MM }),
    [updateLid]
  );
  const keepLipOnly = useCallback(
    () => updateLid({ stackLipOnly: true, separateStackPlate: false }),
    [updateLid]
  );

  const unavailable = useMemo(() => lidTextureUnavailable(params, t), [params, t]);
  const fit = useMemo(() => {
    const resolved = resolveLidTexture(params);
    const face = resolved && lidTopFace(params);
    return {
      depthMm: resolved?.depthMm ?? null,
      hasRoom: !face || planLidRelief(resolved, face, { obstacles: [] }) !== null,
    };
  }, [params]);

  return {
    state: { texture, thin, raisedFromMm: fromMm, ...fit },
    unavailable,
    handlers: { toggle, write, thicken, keepLipOnly },
    t,
  };
}
