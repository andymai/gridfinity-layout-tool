import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TextAnchor, TextMode } from '@/features/bin-designer/types';
import { resolveLidTextStyle } from '@/features/bin-designer/types';
import { isPartialMask } from '@/shared/utils/cellMask';
import { useCaptionToggle } from '../shared/useCaptionToggle';

export function useLidTextSection() {
  const t = useTranslation();
  const { params, setLidText, setLidTextStyle, setLidTextRotation, updateLid } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      setLidText: s.setLidText,
      setLidTextStyle: s.setLidTextStyle,
      setLidTextRotation: s.setLidTextRotation,
      updateLid: s.updateLid,
    }))
  );
  const { lid } = params;

  // Both gated on `stackableTop`, matching the worker's split in
  // `resolveLidInputs`: the persisted lip-only flag can outlive a stack top.
  const lipOnlyTop = lid.stackableTop && lid.stackLipOnly;
  const stackGridOwnsTop = lid.stackableTop && !lid.stackLipOnly;

  const lidText = params.surfaceText?.lidText ?? '';
  const hasLidText = lidText.trim() !== '';
  // Polygon lids are excluded (rectangular auto-fit), mirroring the worker.
  const disabledReason = stackGridOwnsTop
    ? t('binDesigner.lid.text.disabledStackable')
    : isPartialMask(params.cellMask)
      ? t('binDesigner.lid.text.disabledPolygon')
      : undefined;
  const style = resolveLidTextStyle(params.textDefaults, params.surfaceText);

  const commitLidText = useCallback(
    (_id: number, value: string) => setLidText(value),
    [setLidText]
  );

  // Written as the lid's own override, never the shared style: the shared style
  // also drives all four walls.
  const lidStyle = params.surfaceText?.lidStyle;
  const setTextMode = useCallback(
    (mode: TextMode) => {
      if (mode !== style.mode) setLidTextStyle({ ...lidStyle, mode });
    },
    [lidStyle, style.mode, setLidTextStyle]
  );
  const setAnchor = useCallback(
    (anchor: TextAnchor) => {
      if (anchor !== style.anchor) setLidTextStyle({ ...lidStyle, anchor });
    },
    [lidStyle, style.anchor, setLidTextStyle]
  );
  const resetStyle = useCallback(() => setLidTextStyle(null), [setLidTextStyle]);

  const toggleStackLipOnly = useCallback(() => {
    if (!lid.stackableTop) return;
    updateLid({ stackLipOnly: !lid.stackLipOnly });
  }, [lid.stackableTop, lid.stackLipOnly, updateLid]);

  const clearLidText = useCallback(() => setLidText(''), [setLidText]);
  const { isOpen, toggle: toggleLidText } = useCaptionToggle(hasLidText, clearLidText);

  return {
    state: {
      lidText,
      hasLidText,
      isOpen,
      lidStyle,
      textMode: style.mode,
      anchor: style.anchor,
      rotation: params.surfaceText?.lidTextRotation ?? 0,
      disabledReason,
      disabledByStackGrid: stackGridOwnsTop,
      onTrayFloor: !lid.stackableTop && lid.tray.enabled,
      onStackLipFloor: lipOnlyTop,
      embossBlocksStacking: lipOnlyTop && style.mode === 'emboss',
    },
    handlers: {
      commitLidText,
      setTextMode,
      setAnchor,
      setRotation: setLidTextRotation,
      resetStyle,
      toggleLidText,
      toggleStackLipOnly,
    },
    t,
  };
}
