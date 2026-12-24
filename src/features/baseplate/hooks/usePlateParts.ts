import { useMemo } from 'react';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import type { BaseplatePiece } from '../types/tiling';
import type { PlatePart } from '../utils/plateParts';
import { plateParts } from '../utils/plateParts';

const WHOLE: readonly BaseplatePiece[] = [];

export function usePlateParts(params: ResolvedBaseplateParams): readonly PlatePart[] {
  const pieces = useBaseplatePageStore((s) => (s.tiling?.isSplit ? s.tiling.pieces : WHOLE));
  return useMemo(() => plateParts(params, pieces), [params, pieces]);
}
