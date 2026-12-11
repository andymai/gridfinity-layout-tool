import { CONSTRAINTS } from '@/core/constants';
import { isErr } from '@/core/result';
import { gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { splitLayoutBaseplate } from '@/features/baseplate/domain';
import { baseplateSetupLink, buildDrawerLinkLayout } from '@/shared/utils/drawerLink';
import { plateFootprint } from '@/shared/utils/outlineFrame';
import type { DrawerLinkSpec } from '@/shared/utils/drawerLink';
import { sameSettings } from '../changes/settingsPatch';
import type { BaseplateSetupData, BaseplateSetupInput } from '../contract/baseplateSetup';
import type { ToolContext, ToolOutput } from '../contract/tool';
import { prepareBaseplateChanges } from '../changes/baseplateChanges';
import { splitOutcome } from './splitOutcome';

const MM_PER = { mm: 1, cm: 10, in: 25.4 } as const;
const DEFAULT_NAME = 'Baseplate setup';
// A plate within this much of the drawer fits, as the baseplate page's own check has it.
const FIT_SLACK_MM = 0.05;
const UNITS =
  'Paddings, magnet and screw sizes, corner radii and thicknesses are in mm; baseplateWidth, baseplateDepth and the splitOverride cols and rows are in grid units.';

const round = (value: number): number => Math.round(value * 10) / 10;
const size = (w: number, d: number): string => `${w} x ${d}`;
const shown = (value: unknown): string =>
  value === undefined || value === null ? 'not set' : JSON.stringify(value);
const refused = (content: string): ToolOutput<BaseplateSetupData> => ({ isError: true, content });

// The layout that the app starts a drawer link from, with the pitch and the bed of a new layout.
function emptyLayout(): Layout {
  return {
    version: '1.0',
    name: DEFAULT_NAME,
    drawer: { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(12) },
    printBedSize: mm(CONSTRAINTS.PRINT_BED_MM_DEFAULT),
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    categories: [],
    layers: [{ id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) }],
    bins: [],
  };
}

function specOf(input: BaseplateSetupInput): DrawerLinkSpec | string {
  if ((input.drawer === undefined) === (input.grid === undefined)) {
    return 'Give either a measured drawer or a grid size.';
  }
  const name = input.name ?? DEFAULT_NAME;
  const bed = input.bed;
  // The link names the bed in each case, so the app splits for the bed of this answer.
  const bedMm =
    bed === undefined
      ? { width: CONSTRAINTS.PRINT_BED_MM_DEFAULT, depth: CONSTRAINTS.PRINT_BED_MM_DEFAULT }
      : {
          width: round(bed.width * MM_PER[bed.unit]),
          depth: round((bed.depth ?? bed.width) * MM_PER[bed.unit]),
        };
  const onBed = (value: number): boolean =>
    value >= CONSTRAINTS.PRINT_BED_MM_MIN && value <= CONSTRAINTS.PRINT_BED_MM_MAX;
  if (!onBed(bedMm.width) || !onBed(bedMm.depth)) {
    return `A print bed must be from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm on each side.`;
  }
  const extras = { name, bedMm };
  if (input.grid !== undefined) {
    const { width, depth } = input.grid;
    return { widthMm: width * 42, depthMm: depth * 42, grid: { width, depth }, ...extras };
  }
  const { width, depth, unit } = input.drawer ?? { width: 0, depth: 0, unit: 'mm' as const };
  const widthMm = round(width * MM_PER[unit]);
  const depthMm = round(depth * MM_PER[unit]);
  const measurable = (value: number): boolean =>
    value >= CONSTRAINTS.MEASURED_MM_MIN && value <= CONSTRAINTS.MEASURED_MM_MAX;
  if (!measurable(widthMm) || !measurable(depthMm)) {
    return `A drawer must be from ${CONSTRAINTS.MEASURED_MM_MIN} to ${CONSTRAINTS.MEASURED_MM_MAX} mm on each side.`;
  }
  return { widthMm, depthMm, ...extras };
}

/**
 * A baseplate for a drawer or a grid, with the settings that the call
 * changes, built by the code that opens its link. The link makes a new
 * layout on the baseplate page, so the app shows the plate of this answer.
 */
export async function runBaseplateSetup(
  input: BaseplateSetupInput,
  context: ToolContext
): Promise<ToolOutput<BaseplateSetupData>> {
  const spec = specOf(input);
  if (typeof spec === 'string') return refused(spec);
  const name = spec.name ?? DEFAULT_NAME;
  const fitted = buildDrawerLinkLayout(emptyLayout(), spec, name);
  if (isErr(fitted)) {
    return refused(
      `A drawer must hold from 1 to ${CONSTRAINTS.GRID_MAX} grid units of 42 mm on each side; ${size(spec.widthMm, spec.depthMm)} mm does not.`
    );
  }
  const before = fitted.value.baseplateParams;
  if (before === undefined) return refused('The app gave no baseplate for this drawer.');
  let params = before;
  let changes: BaseplateSetupData['changes'] = [];
  if (input.set.length > 0) {
    // The link puts the side of a half unit on the drawer, so a custom split is checked on that side.
    const side = (path: string): 'start' | 'end' | undefined => {
      const value = input.set.findLast((change) => change.path === path)?.value;
      return value === 'start' || value === 'end' ? value : undefined;
    };
    const edgeX = side('fractionalEdgeX');
    const edgeY = side('fractionalEdgeY');
    const prepared = prepareBaseplateChanges(
      before,
      { summary: name, set: input.set },
      {
        ...fitted.value.drawer,
        ...(edgeX ? { fractionalEdgeX: edgeX } : {}),
        ...(edgeY ? { fractionalEdgeY: edgeY } : {}),
      }
    );
    if (prepared.kind === 'refused') {
      const { data } = prepared;
      if (data.outcome !== 'refused') return refused('The app refused these settings.');
      return refused(data.path === null ? data.reason : `${data.path}: ${data.reason}`);
    }
    params = prepared.params;
    changes = prepared.changes.map((change) => ({
      path: change.path,
      from: change.from ?? null,
      to: change.to ?? null,
    }));
  }
  const stored = params as unknown as Record<string, unknown>;
  const plate = Object.fromEntries(
    Object.entries(stored).filter(
      ([key, value]) => !sameSettings(value, (before as unknown as Record<string, unknown>)[key])
    )
  );
  const linked: DrawerLinkSpec = Object.keys(plate).length === 0 ? spec : { ...spec, plate };
  const opened = buildDrawerLinkLayout(emptyLayout(), linked, name);
  // The link holds the settings that differ, so a change that takes a setting away has no place in it.
  if (isErr(opened) || !sameSettings(opened.value.baseplateParams, params)) {
    return refused(
      'The link cannot hold a change that removes a setting. Give the setting a value in its place.'
    );
  }
  const layout = opened.value;
  const footprint = plateFootprint(layout.drawer, params, layout.gridUnitMm);
  const bedMm = {
    width: layout.printBedSize,
    depth: layout.printBedDepth ?? layout.printBedSize,
  };
  const split = splitOutcome(splitLayoutBaseplate(layout), params.splitOverride !== undefined);
  const plateMm = {
    width: round(footprint.plateMm.widthMm),
    depth: round(footprint.plateMm.depthMm),
  };
  const measured = layout.drawer.measuredMm;
  const over = measured
    ? Math.max(
        footprint.plateMm.widthMm - measured.width,
        footprint.plateMm.depthMm - measured.depth
      )
    : 0;
  const overDrawerMm = over > FIT_SLACK_MM ? round(over) : 0;
  const link = baseplateSetupLink(context.origin, linked);
  if (link === null)
    return refused('These settings are too long for a link. Change fewer of them.');
  const fileLink =
    input.exportFormat === undefined ||
    context.printFileLink === undefined ||
    split.data.outcome === 'no-fit'
      ? null
      : await context.printFileLink(JSON.stringify(layout), input.exportFormat, 'baseplate');
  const { width, depth } = footprint.grid;
  const lines = [
    `Baseplate ${JSON.stringify(name)}: a ${size(width, depth)} unit grid (${size(width * 42, depth * 42)} mm)${
      measured ? ` in a ${size(measured.width, measured.depth)} mm drawer` : ''
    }. The whole plate is ${size(plateMm.width, plateMm.depth)} mm, for a ${size(bedMm.width, bedMm.depth)} mm bed.`,
    ...(overDrawerMm > 0
      ? [
          `The plate is ${overDrawerMm} mm larger than the drawer. Make the padding smaller${params.syncWithLayout === false ? ', or the plate size in baseplateWidth and baseplateDepth' : ''}.`,
        ]
      : []),
    ...split.lines,
    changes.length === 0
      ? 'No setting moved.'
      : `Settings that moved: ${changes.map((c) => `${c.path} from ${shown(c.from)} to ${shown(c.to)}`).join('; ')}.`,
    `Open it on the baseplate page as a new layout: ${link}`,
    ...(fileLink === null
      ? []
      : [
          `For the ${input.exportFormat?.toUpperCase() ?? ''} file, give the person this download link. It works for 24 hours. The download is one file, or a ZIP of the pieces with a print guide when the plate prints in pieces. The server makes it on the first open, which can take some minutes for a large plate, with the default print settings: ${fileLink}`,
        ]),
    `The settings, as the baseplate generator stores them. ${UNITS}`,
    JSON.stringify(stored),
  ];
  return {
    isError: false,
    content: lines.join('\n'),
    data: {
      name,
      grid: { width, depth },
      ...(measured ? { drawerMm: { width: measured.width, depth: measured.depth } } : {}),
      plateMm,
      overDrawerMm,
      bedMm,
      ...split.data,
      changes,
      settings: stored,
      link,
      ...(fileLink === null ? {} : { fileLink }),
    },
  };
}
