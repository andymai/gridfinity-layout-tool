import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { splitDefaultBaseplate } from '@/features/baseplate/domain';
import { splitOutcome } from './splitOutcome';
import { estimateStandardBin } from '@/features/bin-designer/domain';
import { suggestBinSize } from '@/features/bin-recommender/domain';
import type {
  BinSizeForData,
  BinSizeForInput,
  PrintEstimateData,
  PrintEstimateInput,
  PrinterBedInput,
  SplitPlanData,
  SplitPlanInput,
  ToolOutput,
} from '@/agent/contract';
import { PRINTER_BED_PRESETS, findPrintersByName } from '@/shared/printSettings/printerBedPresets';
import type { PrinterBedPreset } from '@/shared/printSettings/printerBedPresets';
import { typicalCostPerKg } from '@/shared/printSettings/currency';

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
  const { left = 0, right = 0, front = 0, back = 0 } = input.paddingMm ?? {};
  const tiling = splitDefaultBaseplate(input.grid, bed, GRID_UNIT_MM, input.paddingMm);
  const plateMm = {
    width: round(input.grid.width * GRID_UNIT_MM + left + right, 2),
    depth: round(input.grid.depth * GRID_UNIT_MM + front + back, 2),
  };
  const padded = Object.entries({ left, right, front, back })
    .filter(([, value]) => value > 0)
    .map(([side, value]) => `${side} ${value} mm`)
    .join(', ');
  const plate =
    padded === ''
      ? 'the default plate: no padding, magnets or connectors'
      : `padding (${padded}) and no magnets or connectors`;
  const split = splitOutcome(tiling);
  return {
    isError: false,
    content: [
      `A ${size(input.grid.width, input.grid.depth)} unit baseplate (${size(plateMm.width, plateMm.depth)} mm) on a ${size(bed.width, bed.depth)} mm bed, with ${plate}.`,
      ...split.lines,
    ].join('\n'),
    data: {
      plateMm,
      bedMm: bed,
      ...split.data,
    },
  };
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

const BED_NOTE =
  'When the bed that a read gives already has this size, the bed is set correctly: say so, change nothing, and do not ask for it again. Otherwise, to set it on the open layout, call propose_changes with setPrintBed when you have that tool. By hand, the reader picks the printer in the Printer list under Physical units, in the sidebar of the layout editor or on the baseplate page.';

const bedLine = (one: PrinterBedPreset): string =>
  `- ${one.brand} ${one.model}: ${size(one.widthMm, one.depthMm)} mm`;

export function runPrinterBed(input: PrinterBedInput): { isError: boolean; content: string } {
  const words = input.printer.replace(/\b(3d|printer)\b/gi, ' ').trim();
  const found = findPrintersByName(words, PRINTER_BED_PRESETS);
  if (found.length > 0) {
    return {
      isError: false,
      content: ["From the app's own printer list:", ...found.map(bedLine), BED_NOTE].join('\n'),
    };
  }
  const asked = words.toLowerCase();
  const brand = PRINTER_BED_PRESETS.filter((one) =>
    asked.includes(one.brand.toLowerCase().split(' ')[0])
  );
  return {
    isError: false,
    content: [
      `The app's printer list has no ${JSON.stringify(input.printer)}. Ask the reader for the width and depth of the bed, and do not guess them.`,
      ...(brand.length > 0
        ? ['The printers of that brand in the list:', ...brand.map(bedLine)]
        : []),
      BED_NOTE,
    ].join('\n'),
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
  const costPerKg = input.printer?.filamentCostPerKg ?? typicalCostPerKg('USD');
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
