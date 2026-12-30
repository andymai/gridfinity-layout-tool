import type { PieceBedOverage } from '@/features/baseplate/types/tiling';

export function bedOverageValues(overages: readonly PieceBedOverage[]): {
  pieces: string;
  mm: number;
} {
  return {
    pieces: overages.map((o) => o.label).join(', '),
    mm: Math.ceil(Math.max(...overages.map((o) => Math.max(o.overWidthMm, o.overDepthMm)))),
  };
}
