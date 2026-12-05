import type { BaseplateTiling } from '@/features/baseplate/domain';
import type { SplitPlanData } from '@/agent/contract';

// To 0.01 mm: an overhang under a tenth is still an overhang.
const round = (value: number): number => Math.round(value * 100) / 100;
const size = (w: number, d: number): string => `${w} x ${d}`;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export type SplitOutcome = Pick<
  SplitPlanData,
  'outcome' | 'pieces' | 'columns' | 'rows' | 'bedLoads' | 'overBed'
>;

export function splitOutcome(
  tiling: BaseplateTiling,
  custom = false
): {
  readonly data: SplitOutcome;
  readonly lines: readonly string[];
} {
  const data = {
    pieces: tiling.pieces.map(({ label, widthUnits, depthUnits }) => ({
      label,
      widthUnits,
      depthUnits,
    })),
    columns: tiling.cols,
    rows: tiling.rows,
    bedLoads: tiling.bedLoads,
    overBed: tiling.bedOverages.map(({ label, overWidthMm, overDepthMm }) => ({
      label,
      overWidthMm: Math.max(0, round(overWidthMm)),
      overDepthMm: Math.max(0, round(overDepthMm)),
    })),
  };
  // When the planner finds no split that fits, it falls back to pieces that
  // still overhang the bed, with the excess in bedOverages.
  if (tiling.bedOverages.length > 0) {
    const over = tiling.bedOverages
      .map((piece) => {
        const by = [
          piece.overWidthMm > 0 ? `${round(piece.overWidthMm)} mm too wide` : '',
          piece.overDepthMm > 0 ? `${round(piece.overDepthMm)} mm too deep` : '',
        ].filter(Boolean);
        return `piece ${piece.label} is ${by.join(' and ')}`;
      })
      .join('; ');
    return {
      data: { ...data, outcome: 'no-fit' },
      lines: [
        custom
          ? `The custom split in splitOverride has pieces that do not fit this bed: ${over}. Change it, or set it to null for the split of the generator.`
          : `The baseplate generator found no split that fits this bed: ${over}.`,
      ],
    };
  }
  if (!tiling.isSplit) {
    return {
      data: { ...data, outcome: 'one-piece', pieces: [] },
      lines: ['It prints in one piece.'],
    };
  }
  const groups = new Map<string, number>();
  for (const piece of tiling.pieces) {
    const key = size(piece.widthUnits, piece.depthUnits);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return {
    data: { ...data, outcome: 'split' },
    lines: [
      `It splits into ${plural(tiling.pieces.length, 'piece', 'pieces')}, ${tiling.cols} across and ${tiling.rows} deep: ${[
        ...groups,
      ]
        .map(([key, n]) => `${n} of ${key} units`)
        .join(', ')}.`,
      `That is ${plural(tiling.bedLoads, 'bed load', 'bed loads')}.`,
    ],
  };
}
