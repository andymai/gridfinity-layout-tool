import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { splitDefaultBaseplate } from '@/features/baseplate/domain';
import { estimateStandardBin } from '@/features/bin-designer/domain';
import { suggestBinSize } from '@/features/bin-recommender/domain';
import type {
  BinSizeForData,
  BinSizeForInput,
  PrintEstimateData,
  PrintEstimateInput,
  SplitPlanData,
  SplitPlanInput,
  ToolOutput,
} from '@/agent/contract';

const GRID_UNIT_MM = 42;
const MM_PER = { mm: 1, cm: 10, in: 25.4 } as const;
const BED_MIN_MM = 42;
// Below this share, the top size is one habit among many, not a common size.
const MIN_SHARE = 0.25;

const round = (value: number, places = 0): number => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};
const size = (w: number, d: number): string => `${w} x ${d}`;
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function runSplitPlan(input: SplitPlanInput): ToolOutput<SplitPlanData> {
  const per = MM_PER[input.bed.unit];
  const bed = {
    width: round(input.bed.width * per, 1),
    depth: round((input.bed.depth ?? input.bed.width) * per, 1),
  };
  if (bed.width < BED_MIN_MM || bed.depth < BED_MIN_MM) {
    return {
      isError: true,
      content: `A print bed must be at least ${BED_MIN_MM} mm on each side.`,
    };
  }
  const tiling = splitDefaultBaseplate(input.grid, bed, GRID_UNIT_MM);
  const plateMm = size(input.grid.width * GRID_UNIT_MM, input.grid.depth * GRID_UNIT_MM);
  const data = {
    plateMm: {
      width: input.grid.width * GRID_UNIT_MM,
      depth: input.grid.depth * GRID_UNIT_MM,
    },
    bedMm: bed,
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
      overWidthMm: Math.max(0, round(overWidthMm, 1)),
      overDepthMm: Math.max(0, round(overDepthMm, 1)),
    })),
  };
  const lines = [
    `A ${size(input.grid.width, input.grid.depth)} unit baseplate (${plateMm} mm) on a ${size(bed.width, bed.depth)} mm bed, with the default plate: no padding, magnets or connectors.`,
  ];
  // When the planner finds no split that fits, it falls back to pieces that
  // still overhang the bed, with the excess in bedOverages.
  if (tiling.bedOverages.length > 0) {
    const over = tiling.bedOverages
      .map((piece) => {
        const by = [
          piece.overWidthMm > 0 ? `${round(piece.overWidthMm, 1)} mm too wide` : '',
          piece.overDepthMm > 0 ? `${round(piece.overDepthMm, 1)} mm too deep` : '',
        ].filter(Boolean);
        return `piece ${piece.label} is ${by.join(' and ')}`;
      })
      .join('; ');
    lines.push(`The baseplate generator found no split that fits this bed: ${over}.`);
    return { isError: false, content: lines.join('\n'), data: { ...data, outcome: 'no-fit' } };
  }
  if (!tiling.isSplit) {
    lines.push('It prints in one piece.');
    return {
      isError: false,
      content: lines.join('\n'),
      data: { ...data, outcome: 'one-piece', pieces: [] },
    };
  }
  const groups = new Map<string, number>();
  for (const piece of tiling.pieces) {
    const key = size(piece.widthUnits, piece.depthUnits);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  lines.push(
    `It splits into ${plural(tiling.pieces.length, 'piece', 'pieces')}, ${tiling.cols} across and ${tiling.rows} deep: ${[
      ...groups,
    ]
      .map(([key, n]) => `${n} of ${key} units`)
      .join(', ')}.`,
    `That is ${plural(tiling.bedLoads, 'bed load', 'bed loads')}.`
  );
  return { isError: false, content: lines.join('\n'), data: { ...data, outcome: 'split' } };
}

export function runBinSizeFor(input: BinSizeForInput): ToolOutput<BinSizeForData> {
  const sizes: BinSizeForData['sizes'] = [];
  const lines = input.labels.map((label) => {
    const hit = suggestBinSize(label);
    const name = JSON.stringify(label);
    if (hit === null || hit.p < MIN_SHARE) {
      sizes.push({ label, common: null });
      return `- ${name}: no common size. Size it from what it holds.`;
    }
    const share = Math.round(hit.p * 100);
    const basis = hit.source === 'label' ? 'bins with this label' : 'bins with similar labels';
    // The model smooths its counts, so the share is an estimate.
    const tall = round(hit.size.height * 7 + GRIDFINITY_SPEC.LIP_HEIGHT, 1);
    sizes.push({
      label,
      common: {
        width: hit.size.width,
        depth: hit.size.depth,
        height: hit.size.height,
        heightMm: tall,
        sharePercent: share,
        basis: hit.source === 'label' ? 'label' : 'similar',
      },
    });
    return `- ${name}: ${size(hit.size.width, hit.size.depth)} units, ${hit.size.height}u, ${tall} mm tall with the stacking lip (about ${share}% of ${basis}).`;
  });
  return {
    isError: false,
    content: [
      'The bin size that makers most often gave each label in the app. It is a habit, not a rule: check it against what the bin holds.',
      ...lines,
    ].join('\n'),
    data: { sizes },
  };
}

export function runPrintEstimate(input: PrintEstimateInput): ToolOutput<PrintEstimateData> {
  const settings = {
    ...(input.printer?.nozzleMm === undefined ? {} : { nozzleSizeMm: input.printer.nozzleMm }),
    ...(input.printer?.layerHeightMm === undefined
      ? {}
      : { layerHeightMm: input.printer.layerHeightMm }),
    ...(input.printer?.infillPercent === undefined
      ? {}
      : { infillPercent: input.printer.infillPercent }),
    ...(input.printer?.filamentCostPerKg === undefined
      ? {}
      : { filamentCostPerKg: input.printer.filamentCostPerKg }),
  };
  let grams = 0;
  let meters = 0;
  let minutes = 0;
  let count = 0;
  const bins: PrintEstimateData['bins'] = [];
  const lines = input.bins.map((bin) => {
    const n = bin.count ?? 1;
    const each = estimateStandardBin(bin, settings);
    bins.push({
      ...(bin.label === undefined ? {} : { label: bin.label }),
      width: bin.width,
      depth: bin.depth,
      height: bin.height,
      count: n,
      gramsEach: round(each.gramsFilament, 1),
      minutesEach: each.printTimeMinutes,
    });
    grams += each.gramsFilament * n;
    meters += each.metersFilament * n;
    minutes += each.printTimeMinutes * n;
    count += n;
    const name = bin.label === undefined ? 'bin' : JSON.stringify(bin.label);
    const line = `- ${n > 1 ? `${n} x ` : ''}${name} (${size(bin.width, bin.depth)} units, ${bin.height}u): ${round(each.gramsFilament, 1)} g and ${duration(each.printTimeMinutes)}`;
    // The estimator rounds each bin to 0.1 g and a whole minute, so a total
    // carries up to half a minute of error per bin, as the app's ZIP export does.
    // Grams show to 0.1 g, so a group total agrees with count times the figure shown.
    return n > 1
      ? `${line} each; ${round(each.gramsFilament * n)} g and ${duration(each.printTimeMinutes * n)} in all.`
      : `${line}.`;
  });
  // Cost from the total mass: each bin's cost is already rounded to the cent.
  const costPerKg = input.printer?.filamentCostPerKg ?? DEFAULT_PRINT_SETTINGS.filamentCostPerKg;
  const cost = (grams / 1000) * costPerKg;
  return {
    isError: false,
    content: [
      'Estimates for standard bins: the designer defaults, with a stacking lip and no dividers, magnets or patterns. Features change them. The baseplate is not included. Times count each bin as its own print, with its warm-up, so bins printed together take less.',
      ...lines,
      `Total for ${plural(count, 'bin', 'bins')}: ${round(grams)} g, ${round(meters, 1)} m of filament, ${duration(minutes)} of printing, about $${round(cost, 2).toFixed(2)} of filament.`,
    ].join('\n'),
    data: {
      bins,
      total: {
        bins: count,
        grams: round(grams),
        meters: round(meters, 1),
        minutes: Math.round(minutes),
        cost: round(cost, 2),
      },
    },
  };
}
