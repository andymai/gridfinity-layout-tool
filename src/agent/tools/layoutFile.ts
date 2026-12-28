import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { DesignId, Layout } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { LAYOUT_LINK_MAX_CHARS, layoutLinkUrl } from '@/shared/plan/layoutLink';
import type { PlanMapSource } from '@/shared/plan/planMapView';
import { readLayoutFile } from '@/shared/plan/readLayoutFile';
import { formatCheckFinding } from '../contract/checks';
import { CHECK_LAYOUT_LIMITS } from '../contract/layoutFile';
import type { CheckLayoutData, CheckLayoutInput } from '../contract/layoutFile';
import type { ToolContext, ToolOutput } from '../contract/tool';
import { checkLayout } from '../changes/layoutChecks';
import { printFileIntro } from './printFileIntro';
import {
  buildableLayout,
  countLabelPlates,
  linkedDesignsForFiles,
} from '@/features/bin-designer/domain';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { countLayoutBinFiles, layoutFileTooLarge } from '@/shared/plan/layoutPrintFiles';

export interface CheckLayoutOutput extends ToolOutput<CheckLayoutData> {
  readonly map: PlanMapSource | null;
}

const NO_CATEGORY_COLOR = '#9ca3af';

const refused = (content: string): CheckLayoutOutput => ({ isError: true, content, map: null });

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

function designCounts(file: Record<string, unknown>): { carried: number; skipped: number } {
  const list = Array.isArray(file.linkedDesigns) ? (file.linkedDesigns as unknown[]) : [];
  const skipped = list.filter(
    (design) => (design as { kind?: unknown } | null)?.kind === 'assembly'
  ).length;
  return { carried: list.length - skipped, skipped };
}

/**
 * The download link for the ZIP of Export Layout, when the call asks for one
 * and the server makes print files, and what the person needs to know about it.
 */
async function layoutFileLink(
  layout: Layout,
  input: CheckLayoutInput,
  context: ToolContext
): Promise<{ readonly link: string | null; readonly lines: readonly string[] }> {
  const format = input.exportFormat;
  if (format === undefined || context.printFileLink === undefined) return { link: null, lines: [] };
  const reads = linkedDesignsForFiles(input.layout.linkedDesigns, layout);
  const refusals = reads.flatMap(({ label, binCount, read, unbuildable }) => {
    const none = (count: number, reason: string): string => {
      const bins = count === binCount ? 'the bins' : `${count} of the ${binCount} bins`;
      return `The server makes no print file for ${bins} of ${label}: ${reason}`;
    };
    if (!read.ok) return [none(binCount, read.error.reason)];
    return [...unbuildable].map(([reason, bins]) => none(bins.length, reason));
  });
  const params = new Map(
    reads.flatMap(({ id, read }) => (read.ok ? [[id, read.value.params] as const] : []))
  );
  const paramsOf = (id: DesignId): BinParams | null => params.get(id) ?? null;
  const made = buildableLayout(layout, reads);
  const count = countLayoutBinFiles(made, paramsOf);
  const tooLarge = layoutFileTooLarge({
    binFiles: count,
    labelPlates: countLabelPlates(made, paramsOf, DEFAULT_PRINT_SETTINGS.nozzleSizeMm),
  });
  if (tooLarge !== null) {
    return {
      link: null,
      lines: [`${tooLarge} design_bin gives the file of one design in each call.`],
    };
  }
  const link =
    count === 0
      ? null
      : await context.printFileLink(JSON.stringify(input.layout), format, 'layout');
  if (link === null) return { link: null, lines: refusals };
  return {
    link,
    lines: [
      ...refusals,
      `${printFileIntro(`ZIP of the print files in ${format.toUpperCase()}`, context, 'the ZIP', 'layout')} It holds each bin with a design, their label plates, the baseplate and a manifest, as the export of the app with the default print settings. A bin with no design is not in it, and design_bin gives the file of such a bin: ${link}`,
    ],
  };
}

/** The layout as its links carry it: JSON writes a number out of its range as null. */
function asCarried(layout: CheckLayoutInput['layout']): CheckLayoutInput['layout'] {
  try {
    return JSON.parse(JSON.stringify(layout)) as CheckLayoutInput['layout'];
  } catch {
    return {};
  }
}

export async function runCheckLayout(
  input: CheckLayoutInput,
  context: ToolContext
): Promise<CheckLayoutOutput> {
  const file = asCarried(input.layout);
  const checked = readLayoutFile(file);
  if (!checked.valid) {
    const shown = checked.errors.slice(0, CHECK_LAYOUT_LIMITS.ERRORS);
    const more = checked.errors.length - shown.length;
    return refused(
      [
        'The app does not take this layout file:',
        ...shown.map((error) => `- ${error}`),
        ...(more > 0 ? [`- and ${more} more.`] : []),
        'A bin number is its place in the bins list, from 0. Correct the file and check it again.',
      ].join('\n')
    );
  }
  const url = layoutLinkUrl(context.origin, file);
  if (!isOk(url)) {
    return refused(
      `The layout is too large for a link (${url.error.chars} of ${LAYOUT_LINK_MAX_CHARS} characters). Shorten the labels and notes, or leave the bin designs out.`
    );
  }
  const { layout } = checked;
  const layerNumber = new Map(layout.layers.map((layer, index) => [layer.id, index + 1]));
  const color = new Map(layout.categories.map((category) => [category.id, category.color]));
  const bins = layout.bins.flatMap((bin) => {
    const layer = layerNumber.get(bin.layerId);
    if (layer === undefined) return [];
    return [
      {
        label: bin.label,
        x: bin.x,
        y: bin.y,
        width: bin.width,
        depth: bin.depth,
        layer,
        color: color.get(bin.category) ?? NO_CATEGORY_COLOR,
      },
    ];
  });
  const stashed = layout.bins
    .filter((bin) => bin.layerId === STAGING_ID)
    .slice(0, CHECK_LAYOUT_LIMITS.STASHED)
    .map((bin) => bin.label);
  const findings = checkLayout(layout);
  const designs = designCounts(file);
  const grid: PlanMapSource['grid'] = {
    width: layout.drawer.width,
    depth: layout.drawer.depth,
    ...(layout.drawer.fractionalEdgeX === 'start' ? { fractionalEdgeX: 'start' } : {}),
    ...(layout.drawer.fractionalEdgeY === 'start' ? { fractionalEdgeY: 'start' } : {}),
  };

  const lines = [
    `The app takes "${layout.name}": a ${grid.width} x ${grid.depth} unit grid, ${layout.drawer.height} height units high, with ${plural(layout.layers.length, 'layer', 'layers')}.`,
    `${plural(bins.length, 'bin is', 'bins are')} on the layers.`,
    findings.length === 0
      ? 'The placement checks of the app found nothing.'
      : `The placement checks of the app found:\n${findings.map(formatCheckFinding).join('\n')}`,
  ];
  if (designs.carried > 0) {
    lines.push(
      `The link carries ${plural(designs.carried, 'bin design', 'bin designs')}. The app saves each one on the reader's device when the link opens. The tool does not check a design.`
    );
  }
  if (designs.skipped > 0) {
    lines.push(
      `${plural(designs.skipped, 'assembly design stays', 'assembly designs stay')} out: a link opens bin designs only.`
    );
  }
  lines.push(
    'The link opens the layout as a preview. The app keeps it only when the reader saves it.'
  );
  const printFiles = await layoutFileLink(layout, { ...input, layout: file }, context);
  lines.push(...printFiles.lines);
  const fileLink = printFiles.link;
  return {
    isError: false,
    content: lines.join('\n'),
    map: bins.length > 0 ? { grid, bins } : null,
    data: {
      title: layout.name,
      grid,
      layers: layout.layers.length,
      bins,
      stashed,
      findings,
      designs: designs.carried,
      link: url.value,
      ...(fileLink === null ? {} : { fileLink }),
    },
  };
}
