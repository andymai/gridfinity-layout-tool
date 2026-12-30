import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { TextAnchor, TextMode } from '@/features/bin-designer/types';
import { resolveFloorTextStyle } from '@/features/bin-designer/types';
import { floorTextLock } from '@/features/bin-designer/utils/controlLocks';
import { useCaptionToggle } from '../shared/useCaptionToggle';

export function useFloorTextSection() {
  const t = useTranslation();
  const {
    params,
    floorTextOmitted,
    setFloorText,
    setFloorTextFromBin,
    clearFloorText,
    setFloorTextStyle,
    setFloorTextRotation,
  } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      floorTextOmitted: s.generation.mesh?.floorTextOmitted === true,
      setFloorText: s.setFloorText,
      setFloorTextFromBin: s.setFloorTextFromBin,
      clearFloorText: s.clearFloorText,
      setFloorTextStyle: s.setFloorTextStyle,
      setFloorTextRotation: s.setFloorTextRotation,
    }))
  );

  const text = params.surfaceText?.floorText ?? '';
  const fromBin = params.surfaceText?.floorTextFromBin === true;
  const hasText = text.trim() !== '' || fromBin;
  const style = resolveFloorTextStyle(params.textDefaults, params.surfaceText);

  const { isOpen, toggle } = useCaptionToggle(hasText, clearFloorText);
  const toggleFromBin = useCallback(
    () => setFloorTextFromBin(!fromBin),
    [fromBin, setFloorTextFromBin]
  );

  const commitText = useCallback(
    (_id: number, value: string) => setFloorText(value),
    [setFloorText]
  );

  const floorStyle = params.surfaceText?.floorStyle;
  const setMode = useCallback(
    (mode: TextMode) => {
      if (mode !== style.mode) setFloorTextStyle({ ...floorStyle, mode });
    },
    [floorStyle, style.mode, setFloorTextStyle]
  );
  const setAnchor = useCallback(
    (anchor: TextAnchor) => {
      if (anchor !== style.anchor) setFloorTextStyle({ ...floorStyle, anchor });
    },
    [floorStyle, style.anchor, setFloorTextStyle]
  );
  const resetStyle = useCallback(() => setFloorTextStyle(null), [setFloorTextStyle]);

  return {
    t,
    state: {
      text,
      hasText,
      noRoom: floorTextOmitted && text.trim() !== '',
      fromBin,
      isOpen,
      floorStyle,
      mode: style.mode,
      anchor: style.anchor,
      rotation: params.surfaceText?.floorTextRotation ?? 0,
      disabledReason: floorTextLock(params, t),
    },
    handlers: {
      toggle,
      toggleFromBin,
      commitText,
      setMode,
      setAnchor,
      resetStyle,
      setRotation: setFloorTextRotation,
    },
  };
}
