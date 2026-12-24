import { CATEGORY_COLOR_PALETTE, STAGING_ID } from '@/core/constants';
import { getUserMessage, isOk } from '@/core/result';
import { effectiveGridUnitMmY } from '@/core/types';
import type { BinId, LayerId, Layout } from '@/core/types';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import type { StashReason } from '@/shared/plan/buildPlanLayout';
import { planDesigns, planNoLipBins } from '@/shared/plan/planDesignLinks';
import { PLAN_LINK_MAX_CHARS, planLinkUrl } from '@/shared/plan/planLink';
import type { PlanInput } from '@/shared/plan/planInput';
import { binSplitChunkUnits } from '@/shared/utils/binSplitFit';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { resolveRestingStack } from '@/shared/utils/restingStack';
import { getSplitPositions } from '@/shared/utils/splitPositions';
import type { PlanView } from '../contract/planLayout';
import type { PlanLayoutData } from '../contract/results';
import type { PlanLayoutOutput, ToolContext } from '../contract/tool';

export const STASH_REASONS: Readonly<Record<StashReason, string>> = {
  'too-tall': 'taller than the drawer',
  'stack-too-tall': 'its stack would be higher than the drawer',
  'no-room': 'no room left on its layer',
  'no-support': 'no spot where bins on the layer below hold it fully and evenly',
};

/** FNV-1a over the plan, so a replay of the same call names the same plan. */
export function planHandle(input: PlanInput): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(input)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const units = (value: number): string => String(value);
const round = (value: number): number => Math.round(value * 100) / 100;

/** The largest empty rectangle on a layer, in grid units, from the row histograms of free cells. */
function largestFree(layout: Layout, on: LayerId, step: number): { width: number; depth: number } {
  const cols = Math.round(layout.drawer.width / step);
  const rows = Math.round(layout.drawer.depth / step);
  const taken = new Uint8Array(cols * rows);
  for (const bin of layout.bins) {
    if (bin.layerId !== on) continue;
    for (let y = Math.round(bin.y / step); y < Math.round((bin.y + bin.depth) / step); y++) {
      for (let x = Math.round(bin.x / step); x < Math.round((bin.x + bin.width) / step); x++) {
        taken[y * cols + x] = 1;
      }
    }
  }
  const heights = new Array<number>(cols).fill(0);
  let best = { width: 0, depth: 0 };
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) heights[x] = taken[y * cols + x] ? 0 : heights[x] + 1;
    const open: number[] = [];
    for (let x = 0; x <= cols; x++) {
      const height = x === cols ? 0 : heights[x];
      while (open.length > 0 && heights[open[open.length - 1]] >= height) {
        const depth = heights[open.pop() ?? 0];
        const width = x - (open.length > 0 ? open[open.length - 1] + 1 : 0);
        if (width * depth > best.width * best.depth) best = { width, depth };
      }
      open.push(x);
    }
  }
  return { width: best.width * step, depth: best.depth * step };
}

// A bin that names a design is left out: the design can keep the bin whole, and only the app holds it.
function binsInPieces(
  layout: Layout,
  designs: ReadonlyMap<BinId, unknown>
): PlanLayoutData['printInPieces'] {
  const kinds = new Map<string, PlanLayoutData['printInPieces'][number]>();
  for (const bin of layout.bins) {
    if (bin.layerId === STAGING_ID || designs.has(bin.id)) continue;
    const chunk = binSplitChunkUnits(
      {
        width: bin.width,
        depth: bin.depth,
        gridUnitMm: layout.gridUnitMm,
        gridUnitMmY: effectiveGridUnitMmY(layout),
        overhang: resolveBinOverhang(bin, layout) ?? undefined,
      },
      layout.printBedSize,
      layout.printBedDepth
    );
    const across = getSplitPositions(bin.width, chunk.width).length + 1;
    const along = getSplitPositions(bin.depth, chunk.depth).length + 1;
    if (across * along === 1) continue;
    const key = JSON.stringify([bin.label, bin.width, bin.depth]);
    kinds.set(key, {
      label: bin.label,
      width: bin.width,
      depth: bin.depth,
      count: (kinds.get(key)?.count ?? 0) + 1,
      pieces: across * along,
      pieceSize: { width: bin.width / across, depth: bin.depth / along },
    });
  }
  return [...kinds.values()];
}

export function noLipLines(
  plans: readonly { readonly layout: Layout; readonly bins: PlanInput['bins'] }[]
): string[] {
  const placed = new Map<string, number>();
  const stashed = new Map<string, number>();
  for (const { layout, bins } of plans) {
    const noLip = planNoLipBins(bins);
    for (const bin of layout.bins) {
      if (!noLip.has(bin.id)) continue;
      const counts = bin.layerId === STAGING_ID ? stashed : placed;
      counts.set(bin.label, (counts.get(bin.label) ?? 0) + 1);
    }
  }
  const named = (counts: ReadonlyMap<string, number>): string =>
    [...counts].map(([label, n]) => (n > 1 ? `${n} x ${label}` : label)).join(', ');
  return [
    ...(placed.size === 0
      ? []
      : [
          `No stacking lip: ${named(placed)}. When the reader saves the plan, the app makes a design with no stacking lip for each size of these bins and links the bins to it.`,
        ]),
    ...(stashed.size === 0
      ? []
      : [
          `In the stash, so with the default stacking lip until the reader places them before the save: ${named(stashed)}.`,
        ]),
  ];
}

export function runPlanLayout(
  input: PlanInput,
  context: ToolContext,
  built: ReturnType<typeof buildPlanLayout> = buildPlanLayout(input)
): PlanLayoutOutput {
  if (!isOk(built)) return { isError: true, content: getUserMessage(built.error), plan: null };
  const url = planLinkUrl(context.origin, input);
  if (!isOk(url)) {
    return {
      isError: true,
      content: `The plan is too large for a link (${url.error.chars} of ${PLAN_LINK_MAX_CHARS} characters). Shorten the labels and item lists, or plan fewer bins.`,
      plan: null,
    };
  }
  const { layout, placed, stashed, half, splits } = built.value;
  const handle = planHandle(input);

  const counted = new Map<string, number>();
  for (const bin of placed) {
    const key = `${bin.label} (${units(bin.width)} x ${units(bin.depth)} units, ${bin.height}u${bin.layer > 1 ? `, layer ${bin.layer}` : ''})`;
    counted.set(key, (counted.get(key) ?? 0) + 1);
  }
  const layerOne = layout.layers[0].id;
  const usedCells = layout.bins
    .filter((bin) => bin.layerId === layerOne)
    .reduce((sum, bin) => sum + bin.width * bin.depth, 0);
  const lines = [
    `Planned "${layout.name}" on a ${units(layout.drawer.width)} x ${units(layout.drawer.depth)} unit grid${half ? ' with half units' : ''}.`,
  ];
  const measured = layout.drawer.measuredMm;
  const params = layout.baseplateParams;
  if (measured && params) {
    const size = [measured.width, measured.depth, measured.height]
      .filter((value) => value !== undefined)
      .join(' x ');
    lines.push(
      `Drawer ${size} mm: the baseplate pads ${params.paddingLeft} mm at each side and ${params.paddingFront} mm at the front and the back.`
    );
  }
  lines.push(
    input.bins.length === 0
      ? 'No bins: the plan opens the empty drawer.'
      : `Placed ${placed.length} bins: ${[...counted].map(([key, n]) => (n > 1 ? `${n} x ${key}` : key)).join('; ')}.`
  );
  if (input.categories !== undefined) {
    const colorName = (hex: string): string =>
      CATEGORY_COLOR_PALETTE.find((entry) => entry.color === hex)
        ?.nameKey.split('.')
        .pop() ?? hex;
    lines.push(
      `Categories and their colors: ${layout.categories.map((c) => `${c.name} (${colorName(c.color)})`).join(', ')}.`
    );
  }
  if (built.value.arrangement === 'largest-first') {
    lines.push(
      'The plan places the largest bins first, because category blocks fit fewer bins or could not be found.'
    );
  }
  if (splits.length > 0) {
    const named = input.categories !== undefined;
    const parts = splits.map(
      (s) =>
        `${named ? s.category : `layer ${s.layer}`}${named && s.layer > 1 ? ` on layer ${s.layer}` : ''} in ${s.blocks} blocks`
    );
    lines.push(
      `${named ? 'No single block held each of these categories' : 'No single block held all the bins'}, so the plan splits them: ${parts.join('; ')}.`
    );
  }
  const free = largestFree(layout, layerOne, half ? 0.5 : 1);
  const totalCells = layout.drawer.width * layout.drawer.depth;
  lines.push(
    `Free on layer 1: ${units(totalCells - usedCells)} of ${units(totalCells)} grid cells${free.width > 0 ? `; the largest free area is ${units(free.width)} x ${units(free.depth)} units` : ''}.`
  );
  const stack = {
    tallest: round(resolveRestingStack(layout.bins, layout.layers).tallest),
    drawer: layout.drawer.height,
    drawerHeightGiven: input.grid?.height !== undefined || input.drawer?.height !== undefined,
  };
  if (placed.length > 0) {
    lines.push(
      `The tallest stack is ${stack.tallest} of ${stack.drawer} height units${stack.drawerHeightGiven ? '' : '. The call gives no drawer height, so the plan uses the default. Give the height to check the stacks against the drawer'}.`
    );
  }
  if (stashed.length > 0) {
    lines.push(
      `In the stash, not placed: ${stashed.map((bin) => `${bin.label} (${STASH_REASONS[bin.reason]})`).join('; ')}.`
    );
  }
  const bedMm = {
    width: layout.printBedSize,
    depth: layout.printBedDepth ?? layout.printBedSize,
  };
  const linked = planDesigns(input.bins);
  const printInPieces = binsInPieces(layout, linked);
  if (printInPieces.length > 0) {
    lines.push(
      `Larger than the ${bedMm.width} x ${bedMm.depth} mm print bed: ${printInPieces
        .map(
          (bin) =>
            `${bin.count > 1 ? `${bin.count} x ` : ''}${bin.label} (${units(bin.width)} x ${units(bin.depth)} units, in ${bin.pieces} pieces of ${units(round(bin.pieceSize.width))} x ${units(round(bin.pieceSize.depth))})`
        )
        .join('; ')}. The print list of the app cuts each one into these equal pieces.`
    );
  } else if (input.bed !== undefined && placed.length > linked.size) {
    lines.push(
      linked.size > 0
        ? `Each bin that names no design fits the ${bedMm.width} x ${bedMm.depth} mm print bed in one piece. The bins that name a design are not checked.`
        : `Each bin fits the ${bedMm.width} x ${bedMm.depth} mm print bed in one piece.`
    );
  }
  if (context.savesPlan !== true) lines.push(...noLipLines([{ layout, bins: input.bins }]));
  const designBins = linked.size;
  if (designBins > 0) {
    lines.push(
      `${designBins === 1 ? '1 bin names' : `${designBins} bins name`} one of the reader's designs. The plan opens each one linked to its design where the reader's device holds that design at the bin's size and the layout takes the design at the bin's place, and as a plain bin elsewhere.`
    );
  }

  const plan: PlanView = {
    handle,
    title: layout.name,
    grid: { width: layout.drawer.width, depth: layout.drawer.depth },
    bins: placed.map((bin) => ({
      label: bin.label,
      x: bin.x,
      y: bin.y,
      width: bin.width,
      depth: bin.depth,
      layer: bin.layer,
      color: bin.color,
    })),
    stashed: stashed.map((bin) => ({ label: bin.label, reason: STASH_REASONS[bin.reason] })),
    ...(designBins > 0 ? { designBins } : {}),
    link: url.value,
  };
  return {
    isError: false,
    content: lines.join('\n'),
    plan,
    data: {
      title: plan.title,
      grid: plan.grid,
      bins: [...plan.bins],
      stashed: [...plan.stashed],
      halfGrid: half,
      free: {
        cells: totalCells - usedCells,
        totalCells,
        largest: free.width > 0 ? free : null,
      },
      splits: splits.map((split) => ({
        category: input.categories === undefined ? null : split.category,
        layer: split.layer,
        blocks: split.blocks,
      })),
      largestFirst: built.value.arrangement === 'largest-first',
      stack,
      bedMm,
      printInPieces,
      link: plan.link,
    },
  };
}
