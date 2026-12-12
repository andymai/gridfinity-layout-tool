import { useCallback, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import type {
  TextAnchor,
  TextMode,
  WallTextFace,
  WallTextSide,
} from '@/features/bin-designer/types';
import { WALL_TEXT_SIDES, wallTextFace } from '@/features/bin-designer/types';
import { isPartialMask } from '@/shared/utils/cellMask';
import { insideWallTextBlock } from '@/shared/utils/insideWallTextPlan';

export function useWallTextSection() {
  const {
    params,
    setWallText,
    clearWallText,
    setSurfaceTextAnchor,
    setSurfaceTextStyle,
    setWallTextFace,
    setInsideTextAnchor,
    currentDesignId,
  } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      setWallText: s.setWallText,
      clearWallText: s.clearWallText,
      setSurfaceTextAnchor: s.setSurfaceTextAnchor,
      setSurfaceTextStyle: s.setSurfaceTextStyle,
      setWallTextFace: s.setWallTextFace,
      setInsideTextAnchor: s.setInsideTextAnchor,
      currentDesignId: s.currentDesignId,
    }))
  );
  const t = useTranslation();

  // Mirrors the worker gate in `wallTextLayout.ts`: only polygon bins skip
  // wall text. A solid bin's outer face is the same wall as a hollow one's.
  const wallTexts = params.surfaceText?.walls ?? {};
  const wallTextAnchor: TextAnchor =
    params.surfaceText?.allWallsStyle?.anchor ?? params.textDefaults.anchor;
  const wallTextMode: TextMode =
    params.surfaceText?.allWallsStyle?.mode ?? params.textDefaults.mode;
  const hasAnyWallText = Object.values(wallTexts).some(
    (text) => typeof text === 'string' && text.trim() !== ''
  );
  const wallTextDisabledReason = isPartialMask(params.cellMask)
    ? t('binDesigner.walls.text.disabledPolygon')
    : undefined;

  const wallTextFaces = Object.fromEntries(
    WALL_TEXT_SIDES.map((side) => [side, wallTextFace(params.surfaceText, side)])
  ) as Record<WallTextSide, WallTextFace>;
  const anyWallTextInside = WALL_TEXT_SIDES.some((side) => wallTextFaces[side] === 'inside');
  const insideTextAnchor: TextAnchor = params.surfaceText?.insideStyle?.anchor ?? wallTextAnchor;
  const insideFaceBlocks = Object.fromEntries(
    WALL_TEXT_SIDES.map((side) => [side, insideWallTextBlock(params, side)])
  ) as Record<WallTextSide, ReturnType<typeof insideWallTextBlock>>;
  // Solid blocks every wall at once, so it is said once for the section; a
  // scoop blocks its own wall and is said under that wall.
  const insideFaceSolidNote = WALL_TEXT_SIDES.some((side) => insideFaceBlocks[side] === 'solid')
    ? t('binDesigner.walls.text.face.solidNote')
    : undefined;
  const insideFaceScoopNote = t('binDesigner.walls.text.face.scoopNote');

  // The open state is UI-only: `local || hasText` opens a loaded design with
  // saved wall text without a migration. The local flag resets on a design
  // switch, because the panel is not remounted then.
  const [wallTextOpen, setWallTextOpen] = useState(false);
  const [wallTextDesignId, setWallTextDesignId] = useState(currentDesignId);
  if (wallTextDesignId !== currentDesignId) {
    setWallTextDesignId(currentDesignId);
    setWallTextOpen(false);
  }
  const isWallTextOpen = wallTextOpen || hasAnyWallText;
  const toggleWallText = useCallback(() => {
    if (isWallTextOpen) {
      // Off clears every wall and its per-wall styles, so the geometry matches the toggle.
      clearWallText();
      setWallTextOpen(false);
    } else {
      setWallTextOpen(true);
    }
  }, [isWallTextOpen, clearWallText]);

  // The deferred-commit input reports (id, value); the id is the index into WALL_TEXT_SIDES.
  const commitWallTextAt = useCallback(
    (index: number, value: string) => setWallText(WALL_TEXT_SIDES[index], value),
    [setWallText]
  );

  const allWallsStyle = params.surfaceText?.allWallsStyle;
  const setTextMode = useCallback(
    (mode: TextMode) => {
      if (mode !== wallTextMode) setSurfaceTextStyle({ ...allWallsStyle, mode });
    },
    [allWallsStyle, wallTextMode, setSurfaceTextStyle]
  );
  const resetStyle = useCallback(() => setSurfaceTextStyle(null), [setSurfaceTextStyle]);

  return {
    state: {
      wallTexts,
      allWallsStyle,
      wallTextAnchor,
      wallTextMode,
      hasAnyWallText,
      wallTextDisabledReason,
      wallTextFaces,
      anyWallTextInside,
      insideTextAnchor,
      insideFaceBlocks,
      insideFaceSolidNote,
      insideFaceScoopNote,
      isWallTextOpen,
    },
    handlers: {
      commitWallTextAt,
      setSurfaceTextAnchor,
      setWallTextFace,
      setInsideTextAnchor,
      setTextMode,
      resetStyle,
      toggleWallText,
    },
    t,
  };
}
