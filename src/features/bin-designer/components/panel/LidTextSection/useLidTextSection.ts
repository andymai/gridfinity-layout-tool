import { useCallback, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TextAnchor, TextMode } from '@/features/bin-designer/types';
import { resolveLidTextStyle } from '@/features/bin-designer/types';
import { isPartialMask } from '@/shared/utils/cellMask';

export function useLidTextSection() {
  const t = useTranslation();
  const { params, currentDesignId, setLidText, setLidTextStyle, updateLid } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      currentDesignId: s.currentDesignId,
      setLidText: s.setLidText,
      setLidTextStyle: s.setLidTextStyle,
      updateLid: s.updateLid,
    }))
  );
  const { lid } = params;

  // Both gated on `stackableTop`, matching the worker's split in
  // `resolveLidInputs`: the persisted lip-only flag can outlive a stack top.
  const lipOnlyTop = lid.stackableTop && lid.stackLipOnly;
  const stackGridOwnsTop = lid.stackableTop && !lid.stackLipOnly;

  // Polygon lids are excluded (rectangular auto-fit), mirroring the worker.
  const lidText = params.surfaceText?.lidText ?? '';
  const hasLidText = lidText.trim() !== '';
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

  // The open state is UI-only: `local || hasText` opens a loaded design with
  // saved lid text without a migration. The local flag resets on a design
  // switch, because the panel is not remounted then.
  const [lidTextOpen, setLidTextOpen] = useState(false);
  const [lidTextDesignId, setLidTextDesignId] = useState(currentDesignId);
  if (lidTextDesignId !== currentDesignId) {
    setLidTextDesignId(currentDesignId);
    setLidTextOpen(false);
  }
  const isOpen = lidTextOpen || hasLidText;
  const toggleLidText = useCallback(() => {
    if (isOpen) {
      setLidText('');
      setLidTextOpen(false);
    } else {
      setLidTextOpen(true);
    }
  }, [isOpen, setLidText]);

  return {
    state: {
      lidText,
      hasLidText,
      isOpen,
      lidStyle,
      textMode: style.mode,
      anchor: style.anchor,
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
      resetStyle,
      toggleLidText,
      toggleStackLipOnly,
    },
    t,
  };
}
