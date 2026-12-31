import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TextureConfig } from '@/features/bin-designer/types/texture';
import { WALL_PATTERN_SIDES } from '@/features/bin-designer/types';
import { wallTextureUnavailable } from '@/features/bin-designer/utils/controlLocks';
import {
  wallTextureHoleSides,
  wallTexturePlans,
} from '@/features/bin-designer/utils/printWallTextureVolume';
import { useTranslation } from '@/i18n';
import { resolveWallTexture, WALL_TEXTURE_WALL_MM } from '@/shared/utils/wallTexturePlan';
import type { Side } from '../shared';
import { useRaisedThickness } from '../TextureControls';

const ALL_SIDES = { left: true, right: true, front: true, back: true } as const;

export function useWallTextureSection() {
  const { params, designId, setParams } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      designId: s.currentDesignId,
      setParams: s.setParams,
    }))
  );
  const t = useTranslation();
  const { wallTexture, wallThickness } = params;
  const { fromMm: raisedFromMm, note: noteRaised } = useRaisedThickness(
    designId,
    wallThickness,
    WALL_TEXTURE_WALL_MM
  );

  const write = useCallback(
    (change: Partial<TextureConfig>) => {
      if (wallTexture) setParams({ wallTexture: { ...wallTexture, ...change } });
    },
    [wallTexture, setParams]
  );

  const toggle = useCallback(() => {
    if (wallTexture) {
      setParams({ wallTexture: undefined });
      return;
    }
    const thin = wallThickness < WALL_TEXTURE_WALL_MM;
    setParams({
      wallTexture: { pattern: 'diamond' },
      ...(thin ? { wallThickness: WALL_TEXTURE_WALL_MM } : {}),
    });
    noteRaised(thin ? wallThickness : null);
  }, [wallTexture, wallThickness, noteRaised, setParams]);

  const thicken = useCallback(
    () => setParams({ wallThickness: WALL_TEXTURE_WALL_MM }),
    [setParams]
  );

  const sides = wallTexture?.sides ?? ALL_SIDES;
  const toggleSide = useCallback(
    (side: Side) => {
      if (!wallTexture) return;
      const next = { ...sides, [side]: !sides[side] };
      const { sides: _sides, ...rest } = wallTexture;
      const all = WALL_PATTERN_SIDES.every((s) => next[s]);
      setParams({ wallTexture: all ? rest : { ...rest, sides: next } });
    },
    [wallTexture, sides, setParams]
  );

  const unavailable = useMemo(() => wallTextureUnavailable(params, t), [params, t]);
  const fit = useMemo(
    () => ({
      depthMm: resolveWallTexture(params)?.depthMm ?? null,
      hasHoles: wallTextureHoleSides(params).length > 0,
      hasRoom: wallTexturePlans(params).length > 0,
    }),
    [params]
  );

  return {
    state: {
      texture: wallTexture,
      sides,
      noSide: !WALL_PATTERN_SIDES.some((side) => sides[side]),
      tooThin: wallThickness < WALL_TEXTURE_WALL_MM,
      raisedFromMm,
      ...fit,
    },
    unavailable,
    handlers: { toggle, write, toggleSide, thicken },
    t,
  };
}
