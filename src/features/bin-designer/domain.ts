import { CONSTRAINTS } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, DesignId, Layout } from '@/core/types';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import type { PrintSettings } from '@/shared/printSettings';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import type { PreparedDesign } from '@/agent/changes/designChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckFinding, MyCutoutsData, RoomChange } from '@/agent/contract';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { readCutouts } from '@/agent/reader/cutouts';
import type { TracedOutline } from '@/agent/changes/pocketOutline';
import { isPartialMask } from '@/shared/utils/cellMask';
import { familyOf } from '@/shared/toolSets/catalog';
import type { ToolSetNames } from '@/shared/toolSets/generateToolSet';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import type { BinParams } from './types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { withinWork } from '@/shared/utils/workBudget';
import type { WorkBudget } from '@/shared/utils/workBudget';
import { binDrawingSvg } from './utils/binDrawing';
import type { BinDrawing } from './utils/binDrawing';
import { cutoutRules } from './utils/cutoutRules';
import { checkBinDesignMembers, pocketCopies } from './utils/binDesignChecks';
import { designRules } from './utils/designRules';
import { colorSafeFormat } from './utils/multiColorDesign';
import { withImportedTypes } from './utils/importedSettings';
import { linkedParams } from './utils/linkedParams';
import { optionalSettingsText } from './utils/settingPaths';
import { toStorable } from './utils/storableParams';
import { toolSetStep } from './utils/toolSetStep';
import { validateImportedBinParams } from './utils/importedParams';
import { placedBuildProblem } from './utils/validation';
import type { Translate } from './utils/importedParams';
import { estimatePrint } from './utils/printEstimates';
import type { PrintEstimate } from '@/shared/printSettings';
import { unitsForPlacement, withLayoutUnits } from '@/shared/generation/layoutUnits';
import { placedBinExport } from '@/shared/utils/placedBinExport';
import type { PlacementLayout } from '@/shared/utils/placedBinExport';
import { layoutLabelPlates } from './utils/placedLabelPlates';
import { pickLibraryContent } from './components/CutoutLibrary/libraryContent';
import type { PickedContent } from './components/CutoutLibrary/libraryContent';

export type { PrintEstimate } from '@/shared/printSettings';
export type { PickedContent } from './components/CutoutLibrary/libraryContent';
export { contentBounds } from './components/CutoutLibrary/libraryContent';

/**
 * The React-free entry of this feature for the agent tools, which run in a
 * Vercel function. The print estimate of a standard bin, the designer's
 * defaults at a given size, as the bin designer computes it.
 */
export function estimateStandardBin(
  size: { readonly width: number; readonly depth: number; readonly height: number },
  printSettings: Partial<PrintSettings> = {}
): PrintEstimate {
  return estimatePrint(
    { ...DEFAULT_BIN_PARAMS, width: size.width, depth: size.depth, height: size.height },
    { ...DEFAULT_PRINT_SETTINGS, ...printSettings }
  );
}

export type { PreparedDesign } from '@/agent/changes/designChanges';

type Settings = Record<string, unknown>;

// The app words the import errors through its locale files, which the server
// does not load. They name a structure fault that a setting change cannot
// make, so the key's last part is enough for the rare case.
const plain: Translate = (key, vars) =>
  `${key.split('.').pop() ?? key}${vars ? ` ${JSON.stringify(vars)}` : ''}`;

/** The bed of a layout that sets none. */
const DEFAULT_BED = { printBedSize: CONSTRAINTS.PRINT_BED_MM_DEFAULT, printBedDepth: undefined };

const RULES = designRules({
  defaults: () => ({ ...DEFAULT_BIN_PARAMS }),
  t: plain,
});

/**
 * Runs setting changes on a design, or on the designer defaults when `base`
 * is null, with the checks that the bin designer runs on an Ask AI change.
 */
export function prepareBinDesign(base: Settings | null, input: unknown): PreparedDesign {
  return prepareDesignChanges(base, input, RULES);
}

export function binDesignDefaults(): Settings {
  return RULES.migrate(RULES.defaults());
}

/** The settings that a new design leaves out, so that a read of it does not show them. */
export const optionalDesignSettings = (): string => optionalSettingsText(binDesignDefaults());

// The server loads no locale file, so it holds the English names that the
// editor gives the parts of a set. A test keeps them equal to the locale.
export const TOOL_SET_PART_NAMES: Readonly<Record<string, string>> = {
  'binDesigner.toolSets.pocketNameMetric': '{size} mm wrench',
  'binDesigner.toolSets.pocketNameSae': '{size} in wrench',
  'binDesigner.toolSets.pocketNameHexKeyMetric': '{size} mm hex key',
  'binDesigner.toolSets.pocketNameHexKeySae': '{size} in hex key',
  'binDesigner.toolSets.pocketNameCell': '{size} battery',
  'binDesigner.toolSets.pocketNameDrillMetric': '{size} mm drill bit',
  'binDesigner.toolSets.pocketNameDrillSae': '{size} in drill bit',
  'binDesigner.toolSets.pocketNameDriveSocket': 'Socket {size}',
  'binDesigner.toolSets.fingerChannel': 'Finger channel',
};

const partNames = (spec: ToolSetSpec): ToolSetNames => ({
  pocket: (size) =>
    (TOOL_SET_PART_NAMES[familyOf(spec).text.pocket[spec.units]] ?? '{size}').replace(
      '{size}',
      size
    ),
  channel: TOOL_SET_PART_NAMES['binDesigner.toolSets.fingerChannel'] ?? '',
});

export interface ToolSetOnDesign {
  readonly params: Settings;
  readonly setId: string;
  /** The settings that moved to make room for the set. */
  readonly room: readonly SettingDiff[];
  readonly pockets: number;
  readonly fingerChannel: boolean;
}

function freeSetId(design: BinParams, given: ReadonlySet<string> = new Set()): string {
  const taken = new Set([
    ...given,
    ...Object.keys(design.cutoutToolSets ?? {}),
    ...design.cutouts.flatMap((cutout) => [cutout.groupId, ...(cutout.parentGroups ?? [])]),
  ]);
  // The parts take the set id as the start of their ids, so no cutout may have that start.
  const free = (id: string): boolean =>
    !taken.has(id) && !design.cutouts.some((cutout) => cutout.id.startsWith(`${id}-`));
  let n = 1;
  while (!free(`toolset-${n}`)) n += 1;
  return `toolset-${n}`;
}

/**
 * The editor's Add a tool set on a design, with its resize: a set that needs
 * more room grows the bin through the design settings first. The ids come
 * from the design, so the same call gives the same design. The error is the
 * reason in English, for the caller of a tool.
 */
export function addToolSet(settings: Settings, spec: ToolSetSpec): Result<ToolSetOnDesign, string> {
  const design = settings as unknown as BinParams;
  if (!design.base.solid) {
    return err(
      'The design is not a solid bin after these settings, so its floor cuts no pockets. Set style to solid in the same set.'
    );
  }
  const setId = freeSetId(design);
  const place = (on: BinParams): ReturnType<typeof toolSetStep> => {
    let part = 0;
    return toolSetStep(on, spec, {
      setId,
      partId: () => `${setId}-${(part += 1)}`,
      names: partNames(spec),
      ...DEFAULT_BED,
      halfGridMode: false,
    });
  };
  let step = place(design);
  let room: readonly SettingDiff[] = [];
  if (step.kind === 'grow') {
    const grown = prepareDesignChanges(
      settings,
      {
        summary: 'Room for the tool set',
        target: 'open',
        set: [
          ...(step.size
            ? [
                { path: 'width', value: step.size.width },
                { path: 'depth', value: step.size.depth },
              ]
            : []),
          ...(step.height === null ? [] : [{ path: 'height', value: step.height }]),
          // A fill held from the floor keeps its height in a taller bin, so its top is named to deepen it.
          ...(step.height !== null && step.fillHeld
            ? [{ path: 'cutoutConfig.topOffset', value: step.topOffset }]
            : []),
        ],
      },
      RULES
    );
    if (grown.kind !== 'preview') {
      const why = grown.data.outcome === 'refused' ? ` ${grown.data.reason}` : '';
      return err(`The set needs a larger bin, and the designer refused that size.${why}`);
    }
    room = grown.changes;
    step = place(grown.params as unknown as BinParams);
  }
  if (step.kind === 'empty') return err('The catalog has no outline for these sizes.');
  if (step.kind !== 'placed') {
    return err(
      'No bin size that the designer allows holds this set beside the other pockets. Give fewer sizes, or start from a design with no pockets.'
    );
  }
  const placed = step.params as unknown as Settings;
  const problem = RULES.check(placed) ?? RULES.limits(placed);
  if (problem !== null) return err(problem.reason);
  return ok({
    params: placed,
    setId,
    room,
    pockets: step.params.cutouts.filter(
      (cutout) =>
        cutout.toolSetPart?.startsWith('pocket:') === true &&
        cutout.parentGroups?.includes(setId) === true
    ).length,
    fingerChannel: spec.fingerChannel && !step.channelDropped,
  });
}

export interface PocketsOnDesign {
  readonly params: Settings;
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
  /** The smaller bin that a fit leaves the pockets in, as width and depth settings. */
  readonly room?: readonly RoomChange[];
}

export interface PocketsRefusal {
  /** The change that the editor refused, or null for the changes as a whole. */
  readonly path: string | null;
  readonly reason: string;
  /** The settings that make room for the changes. */
  readonly room?: readonly RoomChange[];
}

/**
 * The cutout editor's steps on the floor of a design: pockets that come, move,
 * change and go, and its arrange tools. A new pocket takes the first free id
 * pocket-<n>, so the same call gives the same design.
 */
export function changePockets(
  settings: Settings,
  set: readonly { readonly path: string; readonly value: unknown }[],
  tracedOutline?: (trace: string) => TracedOutline | null,
  work?: WorkBudget
): Result<PocketsOnDesign, PocketsRefusal> {
  const design = settings as unknown as BinParams;
  if (!design.base.solid) {
    return err({
      path: null,
      reason:
        'The design is not a solid bin after these settings, so its floor cuts no pockets. Set style to solid in the same set.',
    });
  }
  const tooMany = {
    path: null,
    reason: `The design has more than ${CHECK_LIMITS.POCKET_COPIES} pocket copies, the most that this tool changes pockets on. Remove pockets by id first, or change them in the bin designer.`,
  };
  // A removal runs no arrange check, and it is the way back under the limit.
  const onlyRemoves = set.every((change) => change.value === null && !change.path.includes('.'));
  if (pocketsOverLimit(settings) && !onlyRemoves) return err(tooMany);
  const taken = new Set(design.cutouts.map((cutout) => cutout.id));
  let last = 0;
  const givenSets = new Set<string>();
  const editor = cutoutRules(RULES, {
    newId: () => {
      do last += 1;
      while (taken.has(`pocket-${last}`));
      return `pocket-${last}`;
    },
    newSetId: () => {
      const id = freeSetId(design, givenSets);
      givenSets.add(id);
      return id;
    },
    toolSetNames: partNames,
    printBed: () => DEFAULT_BED,
    halfGridMode: () => false,
    nozzleMm: () => null,
    // This tool sends no board, so it never reaches the raised shapes.
    raisedLock: () => 'This tool changes pockets only.',
  });
  const rules = tracedOutline === undefined ? editor : { ...editor, tracedOutline };
  const ran = withinWork(work, () =>
    prepareCutoutChanges(settings, { summary: 'Pockets', set: [...set] }, rules)
  );
  if (isErr(ran)) {
    return err({
      path: null,
      reason: `The pocket changes of this call (${set.length}) are too much work for these pockets. Give fewer fit, arrange or applyFix changes, or fewer designs, in one call, or pockets with fewer outline points.`,
    });
  }
  const prepared = ran.value;
  if (prepared.kind === 'refused') {
    const { data } = prepared;
    return data.outcome === 'refused'
      ? err({ path: data.path, reason: data.reason, ...(data.room ? { room: data.room } : {}) })
      : err({ path: null, reason: 'The cutout editor refused these changes.' });
  }
  const problem = RULES.limits(prepared.params);
  if (problem !== null) return err({ path: problem.path, reason: problem.reason });
  if (pocketsOverLimit(prepared.params) && !onlyRemoves) {
    return err({
      path: null,
      reason: `These changes leave more than ${CHECK_LIMITS.POCKET_COPIES} pocket copies, the most that this tool changes pockets on. Add fewer pockets.`,
    });
  }
  const count = (kind: 'add' | 'change' | 'remove'): number =>
    prepared.rows.filter((row) => row.kind === kind).length;
  return ok({
    params: prepared.params,
    added: count('add'),
    changed: count('change'),
    removed: count('remove'),
    ...(prepared.room ? { room: prepared.room } : {}),
  });
}

// A link is input from anyone. The arrange checks grow with the square of the copies, and the
// list plans the cut of each one.
/** Whether the design has more pocket copies than a tool changes or lists. */
export function pocketsOverLimit(settings: Settings): boolean {
  const design = settings as unknown as BinParams;
  return Math.max(pocketCopies(design), design.cutouts.length) > CHECK_LIMITS.POCKET_COPIES;
}

/** The pockets on the floor, as the cutout editor lists them, or null for a bin that is not solid. */
export function binDesignPockets(settings: Settings, name: string): MyCutoutsData | null {
  const design = settings as unknown as BinParams;
  const { innerW, innerD } = cutoutInterior(design);
  return readCutouts({
    id: null,
    name,
    params: settings,
    board: {
      width: innerW,
      depth: innerD,
      shaped: isPartialMask(design.cellMask),
      solid: design.base.solid,
    },
  }).cutouts;
}

/**
 * The size that a design takes in a drawer, in mm. Width and depth are the
 * grid footprint, which the designer's size line shows. The height is how tall
 * the bin stands with its raised walls, stacking lip and lid, on no baseplate.
 */
export function binDesignSizeMm(settings: Settings): {
  widthMm: number;
  depthMm: number;
  heightMm: number;
} {
  const params = settings as unknown as BinParams;
  return {
    widthMm: params.width * params.gridUnitMm,
    depthMm: params.depth * (params.gridUnitMmY ?? params.gridUnitMm),
    heightMm: assembledHeight(params).totalMm,
  };
}

export type { BinDrawing } from './utils/binDrawing';

// The answer of the tool holds the drawing, and an answer stays under 1 MB.
const DRAWING_CHARS = 600_000;

/** Null for a design with more pocket copies, or more outline points, than a call draws. */
export function binDesignDrawing(settings: Settings, work?: WorkBudget): BinDrawing | null {
  if (pocketsOverLimit(settings)) return null;
  const drawing = withinWork(work, () => binDrawingSvg(settings as unknown as BinParams));
  return isErr(drawing) || drawing.value.svg.length > DRAWING_CHARS ? null : drawing.value;
}

/**
 * The designer's checks of a design on a print bed, then the cutout editor's
 * checks of the pockets on a solid floor. A pocket of a 3D model whose file
 * is not in memory, as on a server, gives a finding that it is not checked.
 */
export function checkBinDesign(
  settings: Settings,
  bedWidthMm: number,
  bedDepthMm: number,
  work?: WorkBudget
): CheckFinding[] {
  const params = settings as unknown as BinParams;
  return checkBinDesignMembers(params, bedWidthMm, bedDepthMm, work).map((one) => one.finding);
}

/**
 * The design in a design file, as the designer loads it: checked, migrated
 * and inside the designer's ranges. Null for a file that the designer refuses.
 */
export function readDesignFile(json: string): { name: string; params: Settings } | null {
  let file: unknown;
  try {
    file = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof file !== 'object' || file === null) return null;
  const { type, version, name, params } = file as Record<string, unknown>;
  if (type !== 'gridfinity-bin-design' || typeof name !== 'string' || name.trim() === '') {
    return null;
  }
  if (typeof version !== 'string' || version === '') return null;
  const loaded = loadBinDesign(params);
  return loaded === null ? null : { name: name.trim().slice(0, 64), params: loaded };
}

export interface DesignForFilesRefusal {
  readonly kind: 'file' | 'imprint' | 'rules';
  readonly reason: string;
}

const hasMeshCutout = (cutouts: unknown): boolean =>
  Array.isArray(cutouts) &&
  cutouts.some(
    (c: unknown) =>
      typeof c === 'object' && c !== null && (c as { shape?: unknown }).shape === 'mesh'
  );

/** The format of a print file of the design, as the export dialog would take it. */
export function printFileFormat<Format extends 'stl' | '3mf' | 'step'>(
  settings: Settings,
  asked: Format
): Format | '3mf' {
  return colorSafeFormat(settings as unknown as BinParams, asked);
}

const explained = (problem: ReturnType<typeof RULES.check>): string | null =>
  problem === null || problem.path === null
    ? (problem?.reason ?? null)
    : `${problem.path}: ${problem.reason}`;

const rulesProblem = (params: Settings): string | null =>
  explained(RULES.limits(params) ?? RULES.check(params));

/**
 * The limit that a design passes in the units a bin gives it. Leaves out the
 * drawer margin, which a bin can reach into by more than the designer lets a
 * design overhang.
 */
function placedLimit(design: BinParams, bin: Bin, layout: Layout): string | null {
  const units = unitsForPlacement(layout, bin, design);
  return explained(RULES.limits(withLayoutUnits(design, units) as unknown as Settings));
}

/** Why a design cannot be built where a bin stands. */
function placedProblem(design: BinParams, bin: Bin, layout: Layout): string | null {
  const { params } = placedBinExport(bin, design, layout);
  const problem = placedBuildProblem(params);
  const pitch = `${layout.gridUnitMm} × ${effectiveGridUnitMmY(layout)} mm`;
  switch (problem) {
    case null:
      return null;
    case 'feet':
      return `base: At the layout's grid unit of ${pitch}, the bin is too narrow for a foot.`;
    case 'height':
      return `height: At the layout's height unit of ${layout.heightUnitMm} mm, the bin is too short for its base.`;
    case 'compartments':
      return `compartments: At the layout's grid unit of ${pitch}, the compartments are too small.`;
  }
}

/**
 * The design that a print file is made from, or why it cannot be made. Its
 * imprints are checked before the load, which refuses a mesh pocket whose
 * file it does not hold.
 */
export function designForFiles(
  json: string
): Result<{ name: string; params: BinParams }, DesignForFilesRefusal> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    raw = null;
  }
  const params = (raw as { params?: { cutouts?: unknown; lid?: { cutouts?: unknown } } } | null)
    ?.params;
  if (hasMeshCutout(params?.cutouts) || hasMeshCutout(params?.lid?.cutouts)) {
    return err({
      kind: 'imprint',
      reason: 'The design has an STL imprint, and the server does not make files with one.',
    });
  }
  const read = readDesignFile(json);
  if (read === null) {
    return err({ kind: 'file', reason: 'The design file is not one that the bin designer opens.' });
  }
  const problem = rulesProblem(read.params);
  if (problem !== null) return err({ kind: 'rules', reason: problem });
  return ok({ name: read.name, params: read.params as unknown as BinParams });
}

export interface LinkedDesignRead {
  readonly id: DesignId;
  /** The design's name in quotes, or its id when the file gives no name. */
  readonly label: string;
  readonly binCount: number;
  readonly read: Result<{ name: string; params: BinParams }, { readonly reason: string }>;
  /** The bins that cannot be built where they stand, by reason. The export leaves them out. */
  readonly unbuildable: ReadonlyMap<string, readonly Bin[]>;
}

/** The layout with only the bins that an export of `reads` makes. */
export function buildableLayout(layout: Layout, reads: readonly LinkedDesignRead[]): Layout {
  // The bins themselves: the import takes a file that gives two of them one id.
  const out = new Set(reads.flatMap(({ unbuildable }) => [...unbuildable.values()].flat()));
  return out.size === 0 ? layout : { ...layout, bins: layout.bins.filter((bin) => !out.has(bin)) };
}

/**
 * How many label plates the layout export makes for the bins, before its bed-fit check
 * drops a plate that no sheet holds.
 */
export function countLabelPlates(
  layout: PlacementLayout & Pick<Layout, 'bins'>,
  paramsOf: (id: DesignId) => BinParams | null,
  nozzleSizeMm: number
): number {
  let count = 0;
  for (const id of new Set(layout.bins.map((bin) => bin.linkedDesignId))) {
    const params = id === undefined ? null : paramsOf(id);
    if (params === null) continue;
    const bins = layout.bins.filter((bin) => bin.linkedDesignId === id);
    count += layoutLabelPlates(params, '', bins, layout, nozzleSizeMm).length;
  }
  return count;
}

/**
 * The design behind each linked bin, from a layout file's `linkedDesigns`, read
 * as `designForFiles` reads a design file. Each comes in the layout's units: a
 * design that the rules allow in its own can have compartments too small there.
 */
export function linkedDesignsForFiles(linkedDesigns: unknown, layout: Layout): LinkedDesignRead[] {
  const entries: unknown[] = Array.isArray(linkedDesigns) ? linkedDesigns : [];
  const binsOf = new Map<DesignId, Bin[]>();
  for (const bin of layout.bins) {
    if (bin.linkedDesignId === undefined) continue;
    const linked = binsOf.get(bin.linkedDesignId);
    if (linked === undefined) binsOf.set(bin.linkedDesignId, [bin]);
    else linked.push(bin);
  }
  return [...binsOf].map(([id, bins]) => {
    const entry = entries.find((e) => (e as { id?: unknown } | null)?.id === id) as
      | { name?: unknown; params?: unknown; kind?: unknown }
      | undefined;
    const name = entry?.name;
    const label =
      typeof name === 'string' && name.trim() !== '' ? `"${name.trim()}"` : `design ${id}`;
    const refused = (reason: string): LinkedDesignRead => ({
      id,
      label,
      binCount: bins.length,
      read: err({ reason }),
      unbuildable: new Map(),
    });
    if (entry === undefined) return refused('linkedDesigns has no entry for it.');
    if (entry.kind === 'assembly') {
      return refused('It is an assembly, and the server makes bin files only.');
    }
    const read = designForFiles(
      JSON.stringify({ type: 'gridfinity-bin-design', version: '1.0', name, params: entry.params })
    );
    if (!read.ok) return refused(read.error.reason);
    const params = withLayoutUnits(read.value.params, layout);
    const unbuildable = new Map<string, Bin[]>();
    for (const bin of bins) {
      // A knife rest has its block's design, and no file of its own.
      if (bin.pairRole === 'rest') continue;
      const limit = placedLimit(params, bin, layout);
      if (limit !== null) return refused(limit);
      const problem = placedProblem(params, bin, layout);
      if (problem === null) continue;
      unbuildable.set(problem, [...(unbuildable.get(problem) ?? []), bin]);
    }
    const value = { name: read.value.name, params };
    return { id, label, binCount: bins.length, read: ok(value), unbuildable };
  });
}

/** Settings from outside the designer, as it loads them. Null for settings that it refuses. */
export function loadBinDesign(params: unknown): Settings | null {
  if (!validateImportedBinParams(params, plain).valid) return null;
  let stored: ReturnType<typeof toStorable>;
  try {
    // As the designer reads a file or a link.
    stored = toStorable(withImportedTypes(params as object));
  } catch {
    return null;
  }
  const linked = stored && linkedParams(stored.params);
  if (linked === null || RULES.limits(linked as unknown as Settings) !== null) return null;
  return linked as unknown as Settings;
}

/** The pockets with these ids of a loaded design, as a save to the cutout library takes them. */
export function libraryContentOf(settings: Settings, ids: readonly string[]): PickedContent {
  const { cutouts, cutoutGroupNames, meshAssets } = settings as unknown as BinParams;
  return pickLibraryContent(
    {
      cutouts,
      ...(cutoutGroupNames === undefined ? {} : { cutoutGroupNames }),
      ...(meshAssets === undefined ? {} : { meshAssets }),
    },
    ids
  );
}
