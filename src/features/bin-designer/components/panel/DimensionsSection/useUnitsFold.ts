import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { CONSTRAINTS } from '@/core/constants';
import { useGridUnitChange } from '@/shared/hooks';
import { useTranslation } from '@/i18n';

// The designer accepts the storage-layer grid pitch range (coreActions clamps
// to 1-200), deliberately wider than the sidebar's 20-60 authoring range.
export const DESIGNER_GRID_UNIT_MM_MIN = 1;
export const DESIGNER_GRID_UNIT_MM_MAX = 200;

export function useUnitsFold() {
  const t = useTranslation();
  const { gridUnitMm, gridUnitMmY, heightUnitMm } = useLayoutStore(
    useShallow((s) => ({
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: s.layout.gridUnitMmY,
      heightUnitMm: s.layout.heightUnitMm,
    }))
  );
  const nonSquare = gridUnitMmY !== undefined && gridUnitMmY !== gridUnitMm;
  const effectiveGridUnitMmY = gridUnitMmY ?? gridUnitMm;

  const handleGridUnitChange = useGridUnitChange();
  const handleHeightUnitChange = useCallback((value: number) => {
    useLayoutStore.getState().setHeightUnitMm(value);
  }, []);

  const nonStandard =
    gridUnitMm !== CONSTRAINTS.GRID_UNIT_MM_DEFAULT ||
    effectiveGridUnitMmY !== CONSTRAINTS.GRID_UNIT_MM_DEFAULT ||
    heightUnitMm !== CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT;

  const summary = t('binDesigner.units.summary', {
    grid: nonSquare ? `${gridUnitMm}×${effectiveGridUnitMmY}` : gridUnitMm,
    height: heightUnitMm,
  });

  return {
    gridUnitMm,
    gridUnitMmY: effectiveGridUnitMmY,
    heightUnitMm,
    nonStandard,
    summary,
    handleGridUnitChange,
    handleHeightUnitChange,
  };
}
