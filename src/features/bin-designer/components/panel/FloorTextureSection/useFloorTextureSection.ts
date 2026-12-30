import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_TEXTURE_SCALE } from '@/features/bin-designer/types/texture';
import type { TextureConfig, TexturePattern } from '@/features/bin-designer/types/texture';
import { floorTextureUnavailable } from '@/features/bin-designer/utils/controlLocks';
import { floorTexturePlans } from '@/features/bin-designer/utils/printFloorTextureVolume';
import { useTranslation } from '@/i18n';
import { compartmentInterior } from '@/shared/utils/compartmentCavities';
import { resolveFloorTexture, textureShape } from '@/shared/utils/floorTexturePlan';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';

export function useFloorTextureSection() {
  const { params, setParams } = useDesignerStore(
    useShallow((s) => ({ params: s.params, setParams: s.setParams }))
  );
  const t = useTranslation();
  const { floorTexture } = params;

  const write = useCallback(
    (change: Partial<TextureConfig>) => {
      if (floorTexture) setParams({ floorTexture: { ...floorTexture, ...change } });
    },
    [floorTexture, setParams]
  );

  const toggle = useCallback(() => {
    setParams({ floorTexture: floorTexture ? undefined : { pattern: 'diamond' } });
  }, [floorTexture, setParams]);

  const setPattern = useCallback((pattern: TexturePattern) => write({ pattern }), [write]);

  const setScalePercent = useCallback(
    (percent: number) => {
      if (Number.isFinite(percent)) {
        write({ scale: Math.min(100, Math.max(0, percent)) / 100 });
      }
    },
    [write]
  );

  const unavailable = useMemo(() => floorTextureUnavailable(params, t), [params, t]);
  const fits = useMemo(
    () =>
      resolveFloorTexture(params) === null ||
      floorTexturePlans(params, compartmentInterior(params), resolveBinFloorMm(params), []).length >
        0,
    [params]
  );

  return {
    state: {
      enabled: floorTexture !== undefined,
      pattern: floorTexture?.pattern ?? 'diamond',
      scalePercent: Math.round((floorTexture?.scale ?? DEFAULT_TEXTURE_SCALE) * 100),
      heightMm: floorTexture ? textureShape(floorTexture).heightMm : 0,
      fits,
    },
    unavailable,
    handlers: { toggle, setPattern, setScalePercent },
    t,
  };
}
