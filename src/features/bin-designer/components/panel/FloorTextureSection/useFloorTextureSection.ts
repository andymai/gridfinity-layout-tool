import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TextureConfig } from '@/features/bin-designer/types/texture';
import { floorTextureUnavailable } from '@/features/bin-designer/utils/controlLocks';
import { designTexturePlans } from '@/features/bin-designer/utils/printFloorTextureVolume';
import { useTranslation } from '@/i18n';
import { resolveFloorTexture, textureShape } from '@/shared/utils/textureShape';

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

  const unavailable = useMemo(() => floorTextureUnavailable(params, t), [params, t]);
  const fits = useMemo(
    () => resolveFloorTexture(params) === null || designTexturePlans(params).length > 0,
    [params]
  );

  return {
    state: {
      texture: floorTexture,
      heightMm: floorTexture ? textureShape(floorTexture).heightMm : 0,
      fits,
    },
    unavailable,
    handlers: { toggle, write },
    t,
  };
}
