import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { LAYOUT_LINK_MAX_CHARS, layoutLinkUrl } from '@/shared/plan/layoutLink';
import type { PlanMapSource } from '@/shared/plan/planMapView';
import { validateImport } from '@/shared/utils/validationImport';
import { formatCheckFinding } from '../contract/checks';
import { CHECK_LAYOUT_LIMITS } from '../contract/layoutFile';
import type { CheckLayoutData, CheckLayoutInput } from '../contract/layoutFile';
import type { ToolContext, ToolOutput } from '../contract/tool';
import { checkLayout } from '../changes/layoutChecks';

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

export function runCheckLayout(input: CheckLayoutInput, context: ToolContext): CheckLayoutOutput {
  const checked = validateImport(input.layout);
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
  const url = layoutLinkUrl(context.origin, input.layout);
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
  const designs = designCounts(input.layout);
  const grid = { width: layout.drawer.width, depth: layout.drawer.depth };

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
    },
  };
}
