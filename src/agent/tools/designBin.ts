import { CONSTRAINTS } from '@/core/constants';
import { isErr, isOk } from '@/core/result';
import {
  addToolSet,
  binDesignDefaults,
  binDesignDrawing,
  binDesignSizeMm,
  checkBinDesign,
  prepareBinDesign,
  readDesignFile,
} from '@/features/bin-designer/domain';
import type { BinDrawing } from '@/features/bin-designer/domain';
import {
  DESIGN_HASH_PREFIX,
  DESIGN_LINK_MAX_CHARS,
  decodeDesignLink,
  designLinkUrl,
} from '@/shared/plan/designLink';
import { compactToolSets } from '@/shared/toolSets/linkedSets';
import { toMm } from '@/shared/utils/lengthUnit';
import { valueAt } from '../changes/settingsPatch';
import { catalogProblem, toolSetSpecOf } from '../changes/toolSetSpec';
import { CHECK_LIMITS, formatCheckFinding } from '../contract/checks';
import { MAX_SETTING_CHANGES } from '../contract/designChanges';
import type { DesignBinData, DesignBinInput } from '../contract/designBin';
import type { ToolContext, ToolOutput } from '../contract/tool';

const UNITS =
  'width and depth are in grid units, and height in height units. Most other lengths are in mm, but walls.<side>.width and depth are percentages of the wall (widthMm and depthMm, when set, replace them in mm), handles.width is a percentage of the wall and handles.verticalPosition a fraction of its height, and label.width is a percentage of the compartment width.';

/** The settings beside a refused path, so the next call can name a real one. */
function siblings(settings: Record<string, unknown>, path: string): string {
  const parent = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '';
  const holder = parent === '' ? settings : valueAt(settings, parent);
  if (typeof holder !== 'object' || holder === null || Array.isArray(holder)) return '';
  const where = parent === '' ? 'The top-level settings are' : `The settings of ${parent} are`;
  return ` ${where}: ${Object.keys(holder).join(', ')}.`;
}

const refused = (content: string): ToolOutput<DesignBinData> => ({ isError: true, content });

interface Moved {
  readonly path: string;
  readonly from?: unknown;
  readonly to?: unknown;
}

const hasCutouts = (lid: unknown): lid is Record<string, unknown> =>
  typeof lid === 'object' && lid !== null && 'cutouts' in lid;

function withoutCutouts(lid: Record<string, unknown>): Record<string, unknown> {
  const { cutouts: _cutouts, ...rest } = lid;
  return rest;
}

const isSolid = (settings: Record<string, unknown>): boolean =>
  (settings.base as { solid?: unknown } | undefined)?.solid === true;

function merged(first: readonly Moved[], second: readonly Moved[]): Moved[] {
  const byPath = new Map<string, Moved>(first.map((change) => [change.path, change]));
  for (const change of second) {
    const earlier = byPath.get(change.path);
    byPath.set(change.path, earlier ? { ...change, from: earlier.from } : change);
  }
  return [...byPath.values()].filter(
    (change) => JSON.stringify(change.from) !== JSON.stringify(change.to)
  );
}
const shown = (value: unknown): string =>
  value === undefined || value === null ? 'not set' : JSON.stringify(value);
const number = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const round = (value: number): number => Math.round(value * 100) / 100;

async function baseDesign(
  link: string
): Promise<{ name: string; params: Record<string, unknown> } | null> {
  const decoded = await decodeDesignLink(
    link.slice(link.indexOf(DESIGN_HASH_PREFIX) + DESIGN_HASH_PREFIX.length)
  );
  return isOk(decoded) ? readDesignFile(decoded.value) : null;
}

/**
 * Designs a bin from setting changes with the bin designer's own checks, and
 * gives it back as a link. The server keeps nothing: a later call takes the
 * link as `base` to change the same design.
 */
export async function runDesignBin(
  input: DesignBinInput,
  context: ToolContext
): Promise<ToolOutput<DesignBinData> & { readonly drawing?: BinDrawing }> {
  const loaded = input.base === undefined ? null : await baseDesign(input.base);
  const base = loaded?.params ?? null;
  if (input.base !== undefined && base === null) {
    return refused(
      'The base link does not hold a design that the bin designer opens. Give the link from an earlier design_bin result, whole.'
    );
  }
  const spec = input.toolSet === undefined ? null : toolSetSpecOf(input.toolSet);
  const unknownSize = spec === null ? null : catalogProblem(spec);
  if (unknownSize !== null) return refused(`toolSet: ${unknownSize}`);
  const start = base ?? binDesignDefaults();
  // A set goes into a solid bin, so the call makes the bin solid where it does not name a style.
  const makeSolid =
    spec !== null &&
    !isSolid(start) &&
    !input.set.some((change) => change.path === 'style' || change.path === 'base.solid');
  // One run checks the solid change after the caller's settings clear what blocks it. A full
  // set leaves the change no place, so it then runs alone, after them.
  const solid = { path: 'style', value: 'solid' };
  const fits = input.set.length < MAX_SETTING_CHANGES;
  const runs = [
    ...(makeSolid && fits ? [[solid, ...input.set]] : input.set.length > 0 ? [input.set] : []),
    ...(makeSolid && !fits ? [[solid]] : []),
  ];
  if (runs.length === 0 && spec === null && base === null) {
    return refused('Give one setting or more in set, a toolSet, or a base link to check.');
  }
  // A check changes nothing, so the design keeps the name that its link gives it.
  const checkOnly = runs.length === 0 && spec === null;
  const name = checkOnly && loaded !== null ? loaded.name : input.name;
  const bedMm =
    input.bed === undefined
      ? { width: CONSTRAINTS.PRINT_BED_MM_DEFAULT, depth: CONSTRAINTS.PRINT_BED_MM_DEFAULT }
      : {
          width: round(toMm(input.bed.width, input.bed.unit)),
          depth: round(toMm(input.bed.depth ?? input.bed.width, input.bed.unit)),
        };
  const onBed = (side: number): boolean =>
    side >= CONSTRAINTS.PRINT_BED_MM_MIN && side <= CONSTRAINTS.PRINT_BED_MM_MAX;
  if (!onBed(bedMm.width) || !onBed(bedMm.depth)) {
    return refused(
      `A print bed side must be from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm.`
    );
  }
  let design = base;
  let settings = start;
  let moved: readonly Moved[] = [];
  for (const set of runs) {
    const prepared = prepareBinDesign(design, {
      summary: input.name,
      target: design === null ? 'new' : 'open',
      ...(design === null ? { name: input.name } : {}),
      set,
    });
    if (prepared.kind === 'refused') {
      const { data } = prepared;
      if (data.outcome !== 'refused') return refused('The designer refused these settings.');
      if (data.path === null) return refused(data.reason);
      return refused(`${data.path}: ${data.reason}${siblings(settings, data.path)}`);
    }
    settings = prepared.params;
    design = settings;
    moved = merged(moved, prepared.changes);
  }
  let toolSet: DesignBinData['toolSet'];
  if (spec !== null) {
    const added = addToolSet(settings, spec);
    if (isErr(added)) return refused(`toolSet: ${added.error}`);
    settings = added.value.params;
    moved = merged(moved, added.value.room);
    const { setId: id, pockets, fingerChannel } = added.value;
    toolSet = { id, pockets, fingerChannel };
  }
  const compact = compactToolSets(settings);
  const url = designLinkUrl(
    context.origin,
    compact === null
      ? { name, params: settings }
      : { name, params: compact.params, toolSets: compact.sets }
  );
  if (!isOk(url)) {
    return refused(
      `The design is too large for a link (${url.error.chars} of ${DESIGN_LINK_MAX_CHARS} characters).`
    );
  }
  const mm = binDesignSizeMm(settings);
  const size = {
    width: number(settings.width, 0),
    depth: number(settings.depth, 0),
    height: number(settings.height, 0),
    widthMm: round(mm.widthMm),
    depthMm: round(mm.depthMm),
    heightMm: round(mm.heightMm),
  };
  // The outlines of a tool set are many times the size of all other settings.
  const { cutouts: _cutouts, meshAssets: _meshes, ...rest } = settings;
  const listed = hasCutouts(rest.lid) ? { ...rest, lid: withoutCutouts(rest.lid) } : rest;
  const changes = moved.map((change) => ({
    path: change.path,
    from: change.from ?? null,
    to: change.to ?? null,
  }));
  const findings = checkBinDesign(settings, bedMm.width, bedMm.depth)
    .slice(0, CHECK_LIMITS.FINDINGS)
    // A finding holds one bed length, which says too little for a bed with two sides.
    .map(({ mm, ...finding }) =>
      mm === undefined || bedMm.width !== bedMm.depth ? finding : { ...finding, mm }
    )
    .map((finding) => ({ ...finding, text: formatCheckFinding(finding).slice(2) }));
  const pockets = isSolid(settings) && Array.isArray(_cutouts) && _cutouts.length > 0;
  const lines = [
    `Bin design ${JSON.stringify(name)}: ${size.width} x ${size.depth} units, ${size.height}u tall (${size.widthMm} x ${size.depthMm} x ${size.heightMm} mm as it stands).`,
    ...(toolSet === undefined || spec === null
      ? []
      : [
          `Tool set ${toolSet.id}: ${toolSet.pockets} pockets for ${spec.units} ${spec.family === 'hexKey' ? 'hex keys' : 'combination wrenches'} (${spec.sizes.join(', ')})${spec.labelSizeMm > 0 ? ', each with its size engraved' : ''}${toolSet.fingerChannel ? ', and a finger channel' : ''}. The link holds the pockets.`,
        ]),
    checkOnly
      ? 'The call changed nothing: it checked the design of the base link.'
      : changes.length === 0
        ? 'No setting moved: each one had that value.'
        : `Settings that moved: ${changes.map((c) => `${c.path} from ${shown(c.from)} to ${shown(c.to)}`).join('; ')}.`,
    findings.length === 0
      ? `The checks of the bin designer on a ${bedMm.width} x ${bedMm.depth} mm print bed found no problem.`
      : `The checks of the bin designer on a ${bedMm.width} x ${bedMm.depth} mm print bed found:`,
    ...findings.map((finding) => `- ${finding.text}`),
    ...(pockets ? ['These checks do not cover the pockets on the floor.'] : []),
    `Open it in the bin designer as a new design: ${url.value}`,
    'To change this design again, call design_bin with this link as base.',
    `The settings, as the bin designer stores them, with no cutouts: the link holds those. ${UNITS}`,
    JSON.stringify(listed),
  ];
  return {
    isError: false,
    content: lines.join('\n'),
    drawing: binDesignDrawing(settings),
    data: {
      name,
      size,
      changes,
      settings: listed,
      ...(toolSet === undefined ? {} : { toolSet }),
      bedMm,
      findings,
      link: url.value,
    },
  };
}
