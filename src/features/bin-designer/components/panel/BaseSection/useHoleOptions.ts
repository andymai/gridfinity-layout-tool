import { useCallback } from 'react';
import type { BaseConfig } from '@/features/bin-designer/types';
import { useTranslation } from '@/i18n';
import { magnetChamferLock } from '@/features/bin-designer/utils/controlLocks';

export function useHoleOptions(
  base: BaseConfig,
  updateBase: (partial: Partial<BaseConfig>) => void
): {
  readonly crushRibs: boolean;
  readonly chamfer: boolean;
  readonly chamferUnavailable: string | undefined;
  readonly setCrushRibs: (on: boolean) => void;
  readonly setChamfer: (on: boolean) => void;
  readonly cornerHolesOnly: boolean;
  readonly setCornerHolesOnly: (on: boolean) => void;
} {
  const t = useTranslation();
  // Off is absence, not `false`, so an untouched design hashes the same.
  const setCrushRibs = useCallback(
    (on: boolean) => updateBase({ magnetCrushRibs: on || undefined }),
    [updateBase]
  );
  const setChamfer = useCallback(
    (on: boolean) => updateBase({ magnetChamfer: on || undefined }),
    [updateBase]
  );
  const setCornerHolesOnly = useCallback(
    (on: boolean) => updateBase({ cornerHolesOnly: on || undefined }),
    [updateBase]
  );
  return {
    crushRibs: base.magnetCrushRibs === true,
    chamfer: base.magnetChamfer === true,
    chamferUnavailable: magnetChamferLock(base, t),
    setCrushRibs,
    setChamfer,
    cornerHolesOnly: base.cornerHolesOnly === true,
    setCornerHolesOnly,
  };
}
