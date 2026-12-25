import type { BinParams, HideablePart } from '@/features/bin-designer/types';
import { hasDetachableFeet } from '@/features/bin-designer/types/base';
import { resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';
import { shouldGenerateKnifeRest } from '@/shared/utils/knifeRestPlan';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { slideTrayProbe } from './controlLocks';

const IS_BUILT: Readonly<Record<HideablePart, (params: BinParams) => boolean>> = {
  lid: shouldGenerateLid,
  feet: (params) =>
    hasDetachableFeet(params.base) && resolveDetachableFeet(params).placements.length > 0,
  tray: (params) => params.slide.enabled && slideTrayProbe(params).tray !== null,
  rest: shouldGenerateKnifeRest,
};

const LOOSE_PARTS = ['lid', 'tray', 'feet', 'rest'] as const satisfies readonly HideablePart[];

/** What is printed apart from the bin. One that is on but does not fit is not built. */
export const looseParts = (params: BinParams): readonly HideablePart[] =>
  LOOSE_PARTS.filter((part) => IS_BUILT[part](params));

export const isLoosePart = (kind: string): kind is HideablePart =>
  (LOOSE_PARTS as readonly string[]).includes(kind);
